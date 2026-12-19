/// <reference types="@vitest/browser-playwright" />
import { Effect, Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { QuestIndex, StringsFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { PROGRESS_FILE_SOURCE, progressFileOf } from "../../src/saves/progress.ts";
import {
  addImportedSave,
  readImportedSaves,
  readSaveSource,
  writeSaveSource,
} from "../../src/saves/save-store.ts";
import { fill, settled, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { card, counted, openApp, openView, restoreUrl, showing } from "../open-app.ts";
import { FILES, CROSSING, prepare, PLACES } from "../agent/fixture.ts";
import { Q1, index, strings } from "../quests/data.ts";
import { FIXTURE_SAVE, fixtureSaves, writeSave } from "../../tools/fixtures/save.ts";
import {
  EARLIER,
  folderStub,
  listing,
  readListing,
  resetSaves,
  saveSource,
  SAVED_AT,
  stubbedRegistry,
  type FolderStub,
} from "./folder-stub.ts";

const Q3 = "A0000000-00000000-00000000-00000003";
const QUESTS = "/data/regions/fixture-land/quests.0123456789abcdef.json";
const FEATURES = "/data/regions/fixture-land/features.0000000000000000.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
// A second contract, so the save's sort can move a quest within one journal group.
const questFiles = () => {
  const [, contract] = index.quests;
  if (contract === undefined) throw new Error("The fixture lost its contract");
  const quests = Schema.encodeSync(QuestIndex)(index);
  return {
    [QUESTS]: {
      ...quests,
      quests: [...quests.quests, { ...quests.quests[1]!, id: Q3, titleStringId: "9000999" }],
    },
    [STRINGS]: {
      locale: "en",
      strings: {
        ...(FILES[STRINGS] as { strings: Record<string, string> }).strings,
        ...Schema.encodeSync(StringsFile)(strings).strings,
        "9000999": "The Second Contract",
      },
    },
  };
};

beforeEach(async () => {
  await prepare();
  await resetSaves();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await resetSaves();
});

const settings = () => page.getByRole("dialog", { name: en.progress.title });
const openSettings = async () => {
  await page.getByRole("button", { name: en.progress.settings }).click();
  await expect.element(settings()).toBeVisible();
};
const picker = (compact = false) =>
  page.getByRole("combobox", {
    name: compact ? en.save.pickerCompact : en.save.picker,
    exact: true,
  });
const options = () =>
  [...document.querySelectorAll('[role="option"]')].map((option) => ({
    label: option.textContent?.trim(),
    disabled:
      option.getAttribute("aria-disabled") === "true" || option.hasAttribute("data-disabled"),
  }));
const saveInput = () => {
  const input = settings()
    .element()
    .querySelector<HTMLInputElement>('input[type="file"][accept=".sav"]');
  if (input === null) throw new Error("Missing save file input");
  return input;
};
const chip = () => page.getByRole("group", { name: en.save.statusChip });
const forgetNow = async () => {
  await settings().getByRole("button", { name: en.save.forget }).click();
  await settings().getByRole("button", { name: en.save.forgetConfirmed }).click();
};
const time = (at: number) =>
  new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
const day = (at: number) =>
  new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(at);

const open = async (url: string, stub: FolderStub, registry = stubbedRegistry(stub)) => {
  await openApp(url, registry);
  await expect.element(counted()).toBeVisible();
  await settled();
};

const box = (element: Element) => element.getBoundingClientRect();
const middle = (element: Element) => box(element).top + box(element).height / 2;
const textOf = (element: Element) =>
  [element, ...element.querySelectorAll("span")].find((each) =>
    [...each.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim()),
  )!;
// The save filter can wrap. Its first and last baselines straddle the middle of the text block.
const capMiddle = (element: Element) => {
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
  element.prepend(marker);
  const first = box(marker).top;
  element.append(marker);
  const baseline = (first + box(marker).top) / 2;
  marker.remove();
  const cap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--w3-cap"));
  return baseline - (cap * parseFloat(getComputedStyle(element).fontSize)) / 2;
};

test.each([1920, 1440])(
  "the save chip and checkboxes align with the legend at %i px (section 6.5)",
  async (width) => {
    const source = saveSource({ player: { region: "fixture-land", x: 0, y: 0, z: 0, yaw: 0 } });
    await Effect.runPromise(writeSaveSource(source));
    await page.viewport(width, 900);
    await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
    await expect.element(chip()).toBeVisible();
    const picker = page.getByRole("combobox", { name: en.save.pickerCompact });
    await expect.element(picker).toBeVisible();
    await openView();
    await document.fonts.ready;
    // A legend row: the 28 px icon box and the label after it.
    const label = document.querySelector('[data-part="label"]')!;
    const row = label.closest("button")!;
    const icon = label.previousElementSibling!;
    const iconMiddle = box(icon).left + box(icon).width / 2 - box(row).left;
    // View's rows sit in their own popover, on the tool rows' columns as Settings' do: the box
    // 10 px in, the label 8 px after it (docs/ui.md §6.5, Tool popovers).
    for (const name of [en.filters.groupPins, en.progress.hideFound, en.save.onlyKnown]) {
      const check = page.getByRole("checkbox", { name }).element();
      const line = check.closest("label")!;
      const text = textOf(line);
      expect(box(check).left + box(check).width / 2 - box(line).left).toBeCloseTo(24, 0);
      expect(box(text).left - box(line).left).toBeCloseTo(46, 0);
      expect(capMiddle(text)).toBeCloseTo(middle(line), 0);
    }
    const status = chip().element();
    const symbol = status.querySelector("svg")!;
    expect(box(symbol).left + box(symbol).width / 2 - box(status).left).toBeCloseTo(iconMiddle, 0);
    expect(box(picker.element()).height).toBe(35);
    const value = picker.element().querySelector("span")!;
    expect(capMiddle(value)).toBeCloseTo(middle(status), 0);
    // Your progress ends the chip, on its middle, without making it taller than the picker's row.
    const progress = chip().getByRole("button", { name: en.progress.settings }).element();
    expect(Math.abs(middle(progress) - middle(status))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box(status).right - box(progress).right - 3)).toBeLessThanOrEqual(0.5);
    expect(box(status).height).toBe(37);
  },
);

test("the chip and settings refresh the sync time on visibility changes and page restores", async () => {
  const source = saveSource();
  await Effect.runPromise(writeSaveSource(source));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await openApp("/fixture-land", stubbedRegistry(folderStub({ _tag: "Unlinked" })));
  await expect.element(chip().getByText("Synced now")).toBeVisible();
  const status = chip().element();
  await openSettings();
  await expect.element(settings().getByText(/Synced now/u)).toBeVisible();
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  const now = vi.spyOn(Date, "now").mockReturnValue(source.syncedAt + 120_000);
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(settings().getByText(/Synced 2 minutes ago/u)).toBeVisible();
  expect(status.textContent).toContain("Synced 2 minutes ago");
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  now.mockReturnValue(source.syncedAt + 180_000);
  visibility.mockReturnValue("visible");
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await expect.element(settings().getByText(/Synced 3 minutes ago/u)).toBeVisible();
  expect(status.textContent).toContain("Synced 3 minutes ago");
});

test("every folder status shows its text, and the sync time, level and unmatched counts without a lone playthrough ID", async () => {
  const source = saveSource();
  await Effect.runPromise(writeSaveSource(source));
  const stub = folderStub({ _tag: "Unlinked" });
  await open("/fixture-land", stub);
  await openSettings();
  const dialog = settings();
  await expect.element(dialog.getByRole("heading", { name: en.save.section })).toBeVisible();
  await dialog.getByRole("button", { name: en.save.link }).click();
  expect(stub.calls.link).toBe(1);
  await expect
    .element(
      dialog.getByText(
        `${fill(en.save.synced, { when: "now" })} · ${fill(en.save.level, { level: 20 })}`,
      ),
    )
    .toBeVisible();
  expect(dialog.element().textContent).not.toContain(source.label.playthrough);
  const unmatched = fill(en.save.unmatched_other, { number: 6 });
  await dialog.getByRole("button", { name: unmatched }).click();
  await expect.element(dialog.getByText(en.save.unmatchedContainers)).toBeVisible();

  stub.setStatus({ _tag: "NeedsPermission", name: "gamesaves" });
  await expect.element(dialog.getByText(fill(en.save.folder, { name: "gamesaves" }))).toBeVisible();
  await dialog.getByRole("button", { name: en.save.reconnect }).click();
  expect(stub.calls.reconnect).toBe(1);

  stub.setStatus({ _tag: "Watching", name: "gamesaves", mode: "poll" });
  await expect
    .element(dialog.getByRole("button", { name: en.save.reconnect }))
    .not.toBeInTheDocument();
  await dialog.getByRole("button", { name: en.save.unlink }).click();
  expect(stub.calls.unlink).toBe(1);

  stub.setStatus({ _tag: "Unsupported" });
  await expect.element(dialog.getByText(en.save.noFolderAccess)).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: en.save.import })).toBeVisible();

  stub.emit({
    _tag: "Skipped",
    file: "AutoSave_9.sav",
    error: new (await import("../../src/data/schema.ts")).UnsupportedSaveVersion({
      saveVersion: 70,
      gameVersion: 29,
    }),
  });
  await expect.element(dialog.getByText(fill(en.save.unsupported, { version: 70 }))).toBeVisible();
  stub.emit({
    _tag: "Skipped",
    file: "AutoSave_10.sav",
    error: new (await import("../../src/data/schema.ts")).SaveFromNewerGame({
      saveVersion: 68,
      gameVersion: 30,
    }),
  });
  await expect.element(dialog.getByText(en.save.newerGameNotRead)).toBeVisible();
  stub.emit({ _tag: "KeptLast", reason: "other-playthrough" });
  await expect.element(dialog.getByText(en.save.keptLast)).toBeVisible();
});

test("a partially read save can be chosen and explains its missing inventory in both languages", async () => {
  const partial = saveSource({}, { unread: [{ part: "inventory", reason: "newerGame" }] });
  const stub = folderStub({ _tag: "Watching", name: "gamesaves", mode: "observe" }, () => partial);
  stub.setList([readListing(partial)]);
  await open("/fixture-land", stub);
  await openSettings();
  await picker().click();
  const option = page.getByRole("option", { name: /Partially read/u });
  await expect.element(option).toBeEnabled();
  await option.click();
  await expect.poll(() => picker().element().textContent).toContain("Partially read");
  await expect
    .element(
      settings().getByRole("status").filter({
        hasText: "Read from your save, except the inventory — saved by a newer game version.",
      }),
    )
    .toBeVisible();
  try {
    await page.viewport(390, 844);
    await i18n.changeLanguage("ru");
    const message = page.getByText(
      "Из сохранения прочитано всё, кроме инвентаря — сохранение создано в более новой версии игры.",
    );
    await expect.element(message).toBeVisible();
    expect(box(message.element()).right).toBeLessThanOrEqual(innerWidth);
    expect(message.element().scrollWidth).toBeLessThanOrEqual(message.element().clientWidth);
  } finally {
    await i18n.changeLanguage("en");
    await page.viewport(1440, 900);
  }
});

test("the status formats a list and counts unread parts in English and Russian", async () => {
  const unread = (["journal", "mapPins", "recipes", "facts", "inventory"] as const).map((part) => ({
    part,
    reason: "damaged" as const,
  }));
  await Effect.runPromise(writeSaveSource(saveSource({}, { unread })));
  await open("/fixture-land", folderStub({ _tag: "Unlinked" }));
  await openSettings();
  await expect
    .element(
      settings().getByText(
        "The atlas couldn’t read 5 parts of your save (the journal, the map pins, the learned recipes, the game facts, and the inventory) because the data is damaged.",
      ),
    )
    .toBeVisible();
  try {
    await i18n.changeLanguage("ru");
    await expect
      .element(page.getByText(/5 разделов сохранения .*игровых фактов и инвентаря/u))
      .toBeVisible();
    await Effect.runPromise(writeSaveSource(saveSource({}, { unread: unread.slice(0, 2) })));
    await expect
      .element(page.getByText(/2 раздела сохранения .*журнала и меток на карте/u))
      .toBeVisible();
  } finally {
    await i18n.changeLanguage("en");
  }
});

test("the status groups unread parts by reason and disappears in manual mode", async () => {
  await Effect.runPromise(
    writeSaveSource(
      saveSource(
        {},
        {
          unread: [
            { part: "journal", reason: "damaged" },
            { part: "player", reason: "newerGame" },
            { part: "mapPins", reason: "damaged" },
          ],
        },
      ),
    ),
  );
  await open("/fixture-land", folderStub({ _tag: "Unlinked" }));
  await openSettings();
  const damaged = settings().getByText(/The data for the journal and the map pins is damaged/u);
  await expect.element(damaged).toBeVisible();
  await expect
    .element(
      settings().getByText(
        /the player position and level because the save is from a newer game version/u,
      ),
    )
    .toBeVisible();
  await picker().click();
  await page.getByRole("option", { name: en.save.manualOnly }).click();
  await expect.element(damaged).not.toBeInTheDocument();
});

test("the picker lists the modes, then the saves by playthrough with their reasons, and a choice pins a save", async () => {
  const current = saveSource({}, { file: "QuickSave_1.sav", modified: SAVED_AT });
  const earlier = saveSource(
    {},
    {
      file: "ManualSave_old.sav",
      modified: SAVED_AT - 86_400_000 * 400,
      kind: "manual",
      playthrough: EARLIER,
      level: 7,
    },
  );
  await Effect.runPromise(writeSaveSource(current));
  const stub = folderStub({ _tag: "Watching", name: "gamesaves", mode: "observe" }, (file) =>
    file === earlier.label.file ? earlier : undefined,
  );
  stub.setList([
    listing("AutoSave_pending.sav", SAVED_AT + 60_000, { _tag: "Pending" }),
    readListing(current),
    listing("AutoSave_new.sav", SAVED_AT - 60_000, { _tag: "Unsupported", saveVersion: 70 }),
    listing("AutoSave_newer.sav", SAVED_AT - 90_000, { _tag: "NewerGame" }),
    listing("CheckPoint_bad.sav", SAVED_AT - 120_000, { _tag: "Corrupt" }, "checkpoint"),
    readListing(earlier),
  ]);
  await open("/fixture-land", stub);
  await openSettings();
  await expect.element(settings().getByText(/Playthrough 1$/u)).toBeVisible();
  await picker().click();
  await expect.poll(() => options().length).toBe(8);
  expect(getComputedStyle(page.getByRole("listbox").element()).overflowWrap).toBe("normal");
  expect(options()).toEqual([
    // Latest names the save it follows.
    {
      label: fill(en.save.latestResolved, { kind: en.save.kindQuick, time: time(SAVED_AT) }),
      disabled: false,
    },
    { label: en.save.manualOnly, disabled: false },
    { label: `${en.save.kindAuto} · ${time(SAVED_AT + 60_000)}`, disabled: false },
    {
      label: `${en.save.kindQuick} · ${time(SAVED_AT)} · ${fill(en.save.level, { level: 20 })} · Fixture Land`,
      disabled: false,
    },
    {
      label: `${en.save.kindAuto} · ${time(SAVED_AT - 60_000)} · ${fill(en.save.unsupported, { version: 70 })}`,
      disabled: true,
    },
    {
      label: `${en.save.kindAuto} · ${time(SAVED_AT - 90_000)} · ${en.save.newerGame}`,
      disabled: true,
    },
    {
      label: `${en.save.kindCheckpoint} · ${time(SAVED_AT - 120_000)} · ${en.save.corrupt}`,
      disabled: true,
    },
    {
      label: `${en.save.kindManual} · ${time(earlier.label.modified)} · ${fill(en.save.level, { level: 7 })} · Fixture Land`,
      disabled: false,
    },
  ]);
  await expect.element(page.getByText(en.save.currentPlaythrough)).toBeVisible();
  await expect
    .element(
      page.getByText(fill(en.save.earlierPlaythrough, { date: day(earlier.label.modified) })),
    )
    .toBeVisible();
  const quick = page.getByRole("option", { name: new RegExp(`^${en.save.kindQuick}`, "u") });
  const earlierSave = page.getByRole("option").last();
  // The list takes keys once focus is on its option; a loaded run gets there after the click returns.
  await expect
    .poll(() => document.activeElement?.closest('[role="listbox"]') ?? null)
    .not.toBeNull();
  await userEvent.keyboard("{End}");
  await expect.element(earlierSave).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Home}");
  await expect.element(page.getByRole("option").first()).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("q");
  await expect.element(quick).toHaveAttribute("data-highlighted");
  // Both intervening saves are unreadable, so the arrows skip them in either direction.
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(earlierSave).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(quick).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{End}{Enter}");
  await expect.element(picker()).toHaveFocus();
  await expect.poll(() => stub.calls.choose.at(-1)).toMatchObject({ file: earlier.label.file });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "null"))
    .toMatchObject({ mode: "pinned", file: earlier.label.file });
  await expect.element(settings().getByText(/Playthrough 2$/u)).toBeVisible();
  // The compact picker in the status chip shows the same choice in its short form.
  await userEvent.keyboard("{Escape}");
  await expect.element(settings()).not.toBeInTheDocument();
  await expect
    .element(picker(true))
    .toHaveTextContent(
      fill(en.save.optionShort, { kind: en.save.kindManual, time: day(earlier.label.modified) }),
    );
  await picker(true).click();
  await page.getByRole("option", { name: en.save.manualOnly }).click();
  await expect.element(picker(true)).toHaveTextContent(en.save.manualOnly);
  await openSettings();
  await expect.element(picker()).toHaveTextContent(en.save.manualOnly);
});

test("without folder access the picker lists the imported saves", async () => {
  const imported = saveSource({}, { file: "QuickSave_imported.sav", imported: true });
  await Effect.runPromise(addImportedSave(imported));
  await Effect.runPromise(writeSaveSource(imported));
  const stub = folderStub({ _tag: "Unsupported" });
  await open("/fixture-land", stub);
  await openSettings();
  await picker().click();
  await expect
    .poll(() => options().map(({ label }) => label))
    .toEqual([
      en.save.latest,
      en.save.manualOnly,
      `${en.save.kindQuick} · ${time(SAVED_AT)} · ${fill(en.save.level, { level: 20 })} · Fixture Land`,
    ]);
});

test("with a folder linked, an imported save lists under Imported, never as gone, and can be picked again", async () => {
  const inFolder = saveSource({}, { file: "AutoSave_1.sav", modified: SAVED_AT, kind: "auto" });
  const imported = saveSource(
    {},
    { file: "QuickSave_imported.sav", modified: SAVED_AT - 60_000, imported: true },
  );
  await Effect.runPromise(writeSaveSource(inFolder));
  const stub = folderStub({ _tag: "Watching", name: "gamesaves", mode: "observe" }, (file) =>
    file === imported.label.file ? imported : undefined,
  );
  stub.setList([readListing(inFolder)]);
  await open("/fixture-land", stub);
  await openSettings();
  await userEvent.upload(saveInput(), new File([new Uint8Array(8)], imported.label.file));
  const label = `${en.save.kindQuick} · ${time(imported.label.modified)} · ${fill(en.save.level, { level: 20 })} · Fixture Land`;
  await expect.element(picker()).toHaveTextContent(label);
  await picker().click();
  await page.getByRole("option", { name: en.save.latest }).click();
  await expect.element(picker()).toHaveTextContent(en.save.latest);
  await picker().click();
  await expect.element(page.getByText(en.save.importedGroup, { exact: true })).toBeVisible();
  expect(options().at(-1)).toEqual({ label, disabled: false });
  expect(document.body.textContent).not.toContain(en.save.goneFromFolder);
  await page.getByRole("option", { name: label }).click();
  await expect.poll(() => stub.calls.choose.at(-1)).toMatchObject({ file: imported.label.file });
  await expect.element(picker()).toHaveTextContent(label);
  expect(document.body.textContent).not.toContain(en.save.goneFromFolder);
});

test(
  "Save not read from an unsupported newest save clears when a good save is imported",
  { timeout: 30_000 },
  async () => {
    await Effect.runPromise(writeSaveSource(saveSource()));
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("status-saves", { recursive: true }).catch(() => undefined);
    const folder = await root.getDirectoryHandle("status-saves", { create: true });
    const writable = await (
      await folder.getFileHandle("AutoSave_9.sav", { create: true })
    ).createWritable();
    await writable.write(new Uint8Array(writeSave({ ...FIXTURE_SAVE, saveVersion: 65 })));
    await writable.close();
    vi.stubGlobal("showDirectoryPicker", () => Promise.resolve(folder));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    // The real folder service and decoder worker.
    await openApp("/fixture-land", AtomRegistry.make());
    await expect.element(counted()).toBeVisible();
    await openSettings();
    await settings().getByRole("button", { name: en.save.link }).click();
    await expect.element(settings().getByRole("button", { name: en.save.unlink })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(chip().getByText(en.save.notRead)).toBeVisible();
    await openSettings();
    await userEvent.upload(
      saveInput(),
      new File([new Uint8Array(writeSave(FIXTURE_SAVE))], "QuickSave_good.sav"),
    );
    await expect
      .element(settings().getByText(fill(en.save.synced, { when: "now" }), { exact: false }))
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(chip().getByText(fill(en.save.synced, { when: "now" }))).toBeVisible();
    await expect.element(chip().getByText(en.save.notRead)).not.toBeInTheDocument();
  },
);

test(
  "an imported save from a newer game says the atlas can't read it yet, not that it is damaged",
  { timeout: 30_000 },
  async () => {
    const newer = fixtureSaves().find(({ name }) => name === "fixture-newer-game.sav");
    if (newer === undefined) throw new Error("Missing the newer-game fixture");
    // The real decoder worker.
    await openApp("/fixture-land", AtomRegistry.make());
    await expect.element(counted()).toBeVisible();
    await openSettings();
    await userEvent.upload(
      saveInput(),
      new File([new Uint8Array(newer.bytes)], "QuickSave_newer.sav"),
    );
    await expect.element(settings().getByText(en.save.newerGameNotRead)).toBeVisible();
    expect(settings().element().textContent).not.toContain(en.save.corrupt);
  },
);

test("Manual marks only and Forget clear Save not read", async () => {
  await Effect.runPromise(writeSaveSource(saveSource()));
  const stub = folderStub({ _tag: "Watching", name: "gamesaves", mode: "observe" });
  await open("/fixture-land", stub);
  stub.emit({ _tag: "KeptLast", reason: "no-valid-save" });
  await expect.element(chip().getByText(en.save.notRead)).toBeVisible();
  await picker(true).click();
  await page.getByRole("option", { name: en.save.manualOnly }).click();
  await expect.element(chip().getByText(en.save.notRead)).not.toBeInTheDocument();
  stub.emit({ _tag: "KeptLast", reason: "no-valid-save" });
  await openSettings();
  await expect.element(settings().getByText(en.save.keptLast)).toBeVisible();
  await forgetNow();
  await expect.element(settings().getByText(en.save.keptLast)).not.toBeInTheDocument();
  expect(stub.calls.forget).toBe(1);
});

test("a save-decided entrance keeps the compact guide reachable on the phone sheet", async () => {
  await page.viewport(390, 844);
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  onTestFinished(async () => {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await page.viewport(1440, 900);
  });
  const door = featureJson("fixture_cave_mouth", "Entrance", -108, -100, {
    nameStringId: "9000001",
  });
  serve({ ...FILES, [FEATURES]: { region: "fixture-land", features: [door] } });
  await Effect.runPromise(writeSaveSource(saveSource()));
  await openApp(
    "/fixture-land?x=-108&y=-100&res=2&sel=" + door.id,
    stubbedRegistry(folderStub({ _tag: "Unsupported" })),
  );
  const inside = card().getByRole("button", { name: en.feature.goInside });
  const mark = card().getByRole("checkbox", {
    name: fill(en.save.myMarkFor, { name: "Fixture Crossing" }),
  });
  const link = card().getByRole("link", {
    name: fill(en.guides.open, { name: "Fixture Crossing", wiki: en.guides.fandom }),
  });
  const tip = page.getByRole("tooltip", { name: en.guides.fandom });
  await expect.element(mark).toBeVisible();
  await document.fonts.ready;
  await settled();
  const first = inside.element().getBoundingClientRect();
  for (const target of [mark.element().closest("label")!, link.element()]) {
    expect(Math.abs(target.getBoundingClientRect().top - first.top)).toBeLessThanOrEqual(0.5);
  }
  inside.element().focus();
  await userEvent.tab();
  await expect.element(mark).toHaveFocus();
  await userEvent.tab();
  await expect.element(link).toHaveFocus();
  await expect.element(tip).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(link).toHaveFocus();
  await userEvent.tab({ shift: true });
  await link.hover();
  await expect.element(tip).toBeVisible();
  expect(tip.element().getBoundingClientRect().right).toBeLessThanOrEqual(390);
  await userEvent.unhover(link);
  await expect.element(tip).not.toBeInTheDocument();
});

test("the card shows the save's state and a separate My mark; Manual marks only shows the mark alone", async () => {
  await Effect.runPromise(
    writeSaveSource(saveSource({ entries: { [`feature:${CROSSING}`]: "discovered" } })),
  );
  const stub = folderStub({ _tag: "Unsupported" });
  await open(`/fixture-land?sel=${CROSSING}`, stub);
  await expect
    .element(card().getByText(fill(en.save.fromSave, { state: en.save.stateFound })))
    .toBeVisible();
  const myMark = card().getByRole("checkbox", {
    name: fill(en.save.myMarkFor, { name: "Fixture Crossing" }),
  });
  await expect.element(myMark).not.toBeChecked();
  await expect.element(myMark).toHaveAttribute("aria-description", en.save.myMarkHint);
  await myMark.click();
  await expect.element(myMark).toBeChecked();
  expect(JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries).toEqual({
    [`feature:${CROSSING}`]: { manual: { source: "manual", state: "found" } },
  });
  // The save still decides what shows.
  await expect
    .element(card().getByText(fill(en.save.fromSave, { state: en.save.stateFound })))
    .toBeVisible();
  await picker(true).click();
  await page.getByRole("option", { name: en.save.manualOnly }).click();
  const plain = card().getByRole("checkbox", {
    name: fill(en.progress.markFeature, { name: "Fixture Crossing" }),
  });
  await expect.element(plain).toBeChecked();
  await expect.element(card().getByText(en.save.decides)).not.toBeInTheDocument();
});

test("a row's box shows the save's state, disabled with its reason, and M writes the manual mark and says so", async () => {
  serve({ ...FILES, ...questFiles() });
  await Effect.runPromise(
    writeSaveSource(saveSource({ entries: { [`quest:${Q1}`]: "completed" }, journalQuests: [Q1] })),
  );
  const stub = folderStub({ _tag: "Unsupported" });
  await open("/fixture-land", stub);
  await page.getByRole("tab", { name: en.quests.heading }).click();
  const row = page.getByRole("checkbox", {
    name: fill(en.progress.markQuest, { name: "The Fixture Errand" }),
  });
  await expect.element(row).toBeChecked();
  await expect.element(row).toBeDisabled();
  await expect.element(row).toHaveAttribute("aria-description", en.save.decides);
  const tip = page.getByRole("tooltip", {
    name: fill(en.progress.source.save, { state: en.progress.done }),
  });
  await row.hover();
  await expect.element(tip).toBeVisible();
  await userEvent.unhover(row);
  await page.getByRole("button", { name: "The Fixture Errand" }).click();
  const header = page.getByRole("checkbox", {
    name: fill(en.progress.savedFor, { name: "The Fixture Errand" }),
  });
  await expect.element(header).toBeChecked();
  await expect.element(header).toHaveAttribute("aria-readonly", "true");
  page.getByRole("button", { name: en.share.quest }).element().focus();
  await userEvent.tab({ shift: true });
  await expect.element(header).toHaveFocus();
  await expect.element(tip).toBeVisible();
  await userEvent.keyboard(" {Enter}");
  await expect.element(header).toBeChecked();
  await expect
    .element(
      page.getByRole("checkbox", {
        name: fill(en.save.myMarkFor, { name: "The Fixture Errand" }),
      }),
    )
    .not.toBeChecked();
  await userEvent.keyboard("m");
  await expect
    .element(page.getByRole("status").filter({ hasText: en.save.markedByHand }))
    .toBeInTheDocument();
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries?.[`quest:${Q1}`])
    .toEqual({ manual: { source: "manual", state: "found" } });
});

test("an unread journal leaves quest marks editable and unmarked quests out of the counts", async () => {
  serve({ ...FILES, ...questFiles() });
  const marks = { [`quest:${Q1}`]: FOUND };
  localStorage.setItem("atlas.progress", JSON.stringify({ version: 1, entries: marks }));
  await Effect.runPromise(writeSaveSource(saveSource({ entries: { [`quest:${Q3}`]: "failed" } })));
  await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
  await Effect.runPromise(
    writeSaveSource(
      saveSource({ trackedQuest: Q3 }, { unread: [{ part: "journal", reason: "damaged" }] }),
    ),
  );
  await expect
    .element(page.getByRole("button", { name: en.quests.legendType.contract }))
    .toHaveAccessibleDescription("Progress unknown");
  await page.getByRole("tab", { name: en.quests.heading }).click();
  const mark = page.getByRole("checkbox", { name: /The Fixture Errand/u });
  await expect.element(mark).toBeEnabled();
  await expect.element(mark).toBeChecked();
  const other = page.getByRole("checkbox", { name: /The Second Contract/u });
  await expect.element(other).toBeEnabled();
  await expect.element(other).not.toBeChecked();
  const tracked = page.getByRole("button", { name: "The Second Contract" });
  await expect.element(tracked).toHaveAttribute("data-selected");
  await expect.element(tracked).not.toHaveAccessibleDescription(/Failed/u);
  expect(JSON.parse(localStorage.getItem("atlas.progress")!).entries).toEqual(marks);
});

test("the journal puts the save's active quests first, marks the tracked one and shows Failed", async () => {
  serve({ ...FILES, ...questFiles() });
  await Effect.runPromise(
    writeSaveSource(
      saveSource({
        entries: { [`quest:${Q3}`]: "active", [`quest:${Q1}`]: "failed" },
        trackedQuest: Q3,
        journalQuests: [Q1, Q3],
      }),
    ),
  );
  const stub = folderStub({ _tag: "Unsupported" });
  await open("/fixture-land", stub);
  await page.getByRole("tab", { name: en.quests.heading }).click();
  const contracts = () =>
    [...document.querySelectorAll("button[aria-label]")]
      .map((button) => button.getAttribute("aria-label"))
      .filter((name) => name === "The Fixture Contract" || name === "The Second Contract");
  await expect.poll(contracts).toEqual(["The Second Contract", "The Fixture Contract"]);
  const tracked = page.getByRole("button", { name: "The Second Contract" });
  await expect.element(tracked).toHaveAttribute("data-selected");
  await expect
    .element(tracked)
    .toHaveAttribute("aria-description", expect.stringContaining(en.save.tracked));
  const failed = page.getByRole("button", { name: "The Fixture Errand" });
  await expect
    .element(failed)
    .toHaveAttribute("aria-description", expect.stringContaining(en.save.failed));
  // Manual marks only restores the journal's own order.
  await page.getByRole("tab", { name: en.filters.heading }).click();
  await picker(true).click();
  await page.getByRole("option", { name: en.save.manualOnly }).click();
  await page.getByRole("tab", { name: en.quests.heading }).click();
  await expect.poll(contracts).toEqual(["The Fixture Contract", "The Second Contract"]);
});

test("the save filter hides the activity pins the save has no tag for", async () => {
  serve({
    ...FILES,
    [FEATURES]: {
      region: "fixture-land",
      features: [
        ...PLACES,
        featureJson("fixture_known_camp", "BanditCamp", 20, 20),
        featureJson("fixture_unknown_camp", "BanditCamp", -20, -20),
      ],
    },
  });
  await Effect.runPromise(
    writeSaveSource(
      saveSource({
        knownTags: ["fixture_known_camp"],
        journalQuests: [],
        player: { region: "fixture-land", x: 0, y: 0, z: 0, yaw: 0 },
      }),
    ),
  );
  const stub = folderStub({ _tag: "Unsupported" });
  await page.viewport(1440, 900);
  await open("/fixture-land", stub);
  await openView();
  await expect.element(page.getByRole("checkbox", { name: en.save.onlyKnown })).toBeVisible();
  // The save filter sits on its own row below Hide found.
  const row = (name: string) => {
    const label = page.getByRole("checkbox", { name }).element().closest("label");
    if (label === null) throw new Error(`No ${name} row`);
    return label.getBoundingClientRect();
  };
  const [known, hidden] = [row(en.save.onlyKnown), row(en.progress.hideFound)];
  expect(known.top).toBeGreaterThanOrEqual(hidden.bottom - 0.5);
  const before = document.body.textContent?.match(/(\d+) of (\d+) shown/u);
  if (before === null || before === undefined) throw new Error("No pin count");
  const [visible, total] = [Number(before[1]), Number(before[2])];
  await page.getByRole("checkbox", { name: en.save.onlyKnown }).click();
  // The unknown camp, and the starts of both quests, which the save has not begun.
  await expect.element(showing(visible - 3, total)).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("atlas.filters") ?? "{}").onlyKnown).toBe(true);
  await Effect.runPromise(
    writeSaveSource(saveSource({}, { unread: [{ part: "mapPins", reason: "damaged" }] })),
  );
  await expect.element(page.getByRole("checkbox", { name: en.save.onlyQuestStarts })).toBeChecked();
  await expect.element(showing(visible - 2, total)).toBeInTheDocument();
  await Effect.runPromise(
    writeSaveSource(saveSource({}, { unread: [{ part: "journal", reason: "damaged" }] })),
  );
  await expect.element(page.getByRole("checkbox", { name: en.save.onlyActivities })).toBeChecked();
  await expect.element(showing(visible - 2, total)).toBeInTheDocument();
  await Effect.runPromise(
    writeSaveSource(
      saveSource(
        {},
        {
          unread: [
            { part: "journal", reason: "damaged" },
            { part: "mapPins", reason: "damaged" },
          ],
        },
      ),
    ),
  );
  await expect.element(showing(visible, total)).toBeInTheDocument();
  await expect
    .element(page.getByRole("checkbox", { name: en.save.onlyActivities }))
    .not.toBeInTheDocument();
});

test("Forget save progress clears the save source and keeps the manual marks", async () => {
  await Effect.runPromise(writeSaveSource(saveSource()));
  const manual = {
    version: 1,
    entries: { [`feature:${CROSSING}`]: { manual: { source: "manual", state: "found" } } },
  };
  localStorage.setItem("atlas.progress", JSON.stringify(manual));
  const stub = folderStub({ _tag: "Unsupported" });
  await open("/fixture-land", stub);
  await expect.element(picker(true)).toBeVisible();
  await openSettings();
  await expect.element(settings().getByRole("button", { name: en.save.forget })).toBeVisible();
  await settings().getByRole("button", { name: en.save.forget }).click();
  await expect.element(settings().getByText(en.save.confirmForget)).toBeVisible();
  await settings().getByRole("button", { name: en.save.forgetConfirmed }).click();
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeUndefined();
  expect(stub.calls.forget).toBe(1);
  expect(JSON.parse(localStorage.getItem("atlas.progress") ?? "{}")).toEqual(manual);
  await expect.element(picker(true)).not.toBeInTheDocument();
});

test("a Forget that fails keeps its confirmation open and says so", async () => {
  await Effect.runPromise(writeSaveSource(saveSource()));
  const stub = folderStub({ _tag: "Watching", name: "gamesaves", mode: "observe" });
  stub.failForget(true);
  await open("/fixture-land", stub);
  await openSettings();
  await forgetNow();
  await expect.element(settings().getByRole("alert")).toHaveTextContent(en.save.forgetFailed);
  const confirm = settings().getByRole("button", { name: en.save.forgetConfirmed });
  await expect.element(confirm).toBeVisible();
  expect(await Effect.runPromise(readSaveSource)).toBeDefined();
  stub.failForget(false);
  await confirm.click();
  await expect.element(confirm).not.toBeInTheDocument();
  await expect.element(settings().getByRole("alert")).not.toBeInTheDocument();
  expect(stub.calls.forget).toBe(2);
});

test("a progress file dropped on the dialog goes to the progress import, and another file is not a save", async () => {
  const stub = folderStub({ _tag: "Unlinked" });
  await open("/fixture-land", stub);
  await openSettings();
  const drop = (file: File) => {
    const data = new DataTransfer();
    data.items.add(file);
    const target = settings().getByText(en.progress.marksDescription).element();
    for (const type of ["dragenter", "dragover", "drop"]) {
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
      );
    }
  };
  drop(new File(["{}"], "atlas-progress.json", { type: "application/json" }));
  await expect.element(settings().getByText("atlas-progress.json")).toBeVisible();
  await expect
    .element(settings().getByRole("button", { name: en.progress.merge }))
    .not.toBeDisabled();
  expect(settings().element().textContent).not.toContain(en.save.corrupt);
  drop(new File(["png"], "map.png", { type: "image/png" }));
  await expect.element(settings().getByText(en.save.notSave)).toBeVisible();
  expect(settings().element().textContent).not.toContain(en.save.corrupt);
});

test("importing a save sends nothing over the network", { timeout: 45_000 }, async () => {
  // The real folder service and decoder worker, with the generated version 68 fixture.
  await openApp("/fixture-land", AtomRegistry.make());
  await expect.element(counted()).toBeVisible();
  await openSettings();
  await expect.element(settings().getByRole("button", { name: en.save.import })).toBeVisible();
  const upload = (name: string) =>
    userEvent.upload(saveInput(), new File([new Uint8Array(writeSave(FIXTURE_SAVE))], name));
  // A first import loads the decoder worker and the join's files, which a dev server hands over
  // module by module and at a pace no quiet period can wait out; the second import is then the
  // only thing the network could see.
  await upload("QuickSave_warm.sav");
  await expect
    .poll(() => Effect.runPromise(readSaveSource).then((source) => source?.label.file), {
      timeout: 30_000,
    })
    .toBe("QuickSave_warm.sav");
  await settled();
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  fetchSpy.mockClear();
  const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
  const beacon = vi.spyOn(navigator, "sendBeacon");
  performance.clearResourceTimings();
  await upload("QuickSave_fixture.sav");
  await expect
    .poll(() => Effect.runPromise(readSaveSource).then((source) => source?.label.file))
    .toBe("QuickSave_fixture.sav");
  await expect
    .element(settings().getByText(fill(en.save.synced, { when: "now" }), { exact: false }))
    .toBeVisible();
  await settled();
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhr).not.toHaveBeenCalled();
  expect(beacon).not.toHaveBeenCalled();
  expect(performance.getEntriesByType("resource")).toEqual([]);
});

test("Close is enabled as soon as the progress import reports its result", async () => {
  await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
  await openSettings();
  await chooseProgress("invalid");
  const close = settings().getByRole("button", { name: en.progress.closeLabel });
  const disabled: Array<boolean> = [];
  const observer = new MutationObserver(() => {
    if (settings().element().textContent.includes(en.progress.invalid)) {
      disabled.push(close.element().matches(":disabled"));
    }
  });
  observer.observe(settings().element(), { subtree: true, characterData: true, childList: true });
  onTestFinished(() => observer.disconnect());
  // A file read that finishes during the click lets React commit between promise callbacks.
  vi.spyOn(File.prototype, "text").mockResolvedValueOnce("invalid");
  await settings().getByRole("button", { name: en.progress.merge, exact: true }).click();
  await expect.element(settings().getByText(en.progress.invalid)).toBeVisible();
  expect(disabled[0]).toBe(false);
});

test("a progress import blocks another import and dismissal until the save is written", async () => {
  await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
  await openSettings();
  await chooseProgress(progressText([`quest:${Q1}`], true));
  const button = (name: string) => settings().getByRole("button", { name, exact: true });
  await navigator.locks.request("atlas.saveSource", async () => {
    await button(en.progress.merge).click();
    await expect.element(settings().getByText(en.progress.importing)).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(settings()).toBeVisible();
    await expect.element(button(en.progress.closeLabel)).toBeDisabled();
    await expect.element(button(en.progress.merge)).toBeDisabled();
    await expect.element(button(en.progress.replace)).toBeDisabled();
    await expect.element(button(en.save.import)).toBeDisabled();
  });
  await expect.element(button(en.progress.closeLabel)).toBeEnabled();
  await expect.element(button(en.save.import)).toBeEnabled();
  await userEvent.keyboard("{Escape}");
  await expect.element(settings()).not.toBeInTheDocument();
});

test("a save import blocks a progress import until the save is written", async () => {
  await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
  await openSettings();
  await chooseProgress(progressText([`quest:${Q1}`], true));
  const merge = settings().getByRole("button", { name: en.progress.merge, exact: true });
  await expect.element(merge).toBeEnabled();
  await navigator.locks.request("atlas.saveSource", async () => {
    await userEvent.upload(saveInput(), new File(["save"], "QuickSave_fixture.sav"));
    await expect.element(settings().getByText(en.save.syncing)).toBeVisible();
    await expect
      .element(settings().getByRole("button", { name: en.progress.closeLabel }))
      .toBeDisabled();
    await expect.element(merge).toBeDisabled();
  });
  await expect.element(merge).toBeEnabled();
});

test("a progress file whose save cannot be stored imports no marks and says so", async () => {
  const stub = folderStub({ _tag: "Unlinked" });
  await open("/fixture-land", stub);
  await openSettings();
  await chooseProgress(progressText([`quest:${Q1}`], true));
  const merge = settings().getByRole("button", { name: en.progress.merge, exact: true });
  const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
    throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
  });
  await merge.click();
  await expect.element(settings().getByText(en.progress.unavailable)).toBeVisible();
  expect(localStorage.getItem("atlas.progress")).toBeNull();
  // The same file imports both halves once the store accepts writes.
  put.mockRestore();
  await merge.click();
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeDefined();
  await expect
    .poll(() =>
      Object.keys(JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries ?? {}),
    )
    .toEqual([`quest:${Q1}`]);
});

const FOUND = { manual: { source: "manual", state: "found" } } as const;
const progressInput = () => {
  const input = settings()
    .element()
    .querySelector<HTMLInputElement>('input[type="file"][accept=".json,application/json"]');
  if (input === null) throw new Error("Missing progress file input");
  return input;
};
const chooseProgress = (text: string) =>
  userEvent.upload(
    progressInput(),
    new File([text], "progress.json", { type: "application/json" }),
  );
const progressText = (marks: ReadonlyArray<string>, withSave: boolean) =>
  JSON.stringify(
    progressFileOf(
      { version: 1, entries: Object.fromEntries(marks.map((key) => [key, FOUND])) },
      withSave ? saveSource({ entries: { [`feature:${CROSSING}`]: "discovered" } }) : undefined,
      "fixture",
    ),
  );
// Only the marks' key fails, as a full or blocked localStorage does; the save choice still writes.
const failMarks = () => {
  const write = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === "atlas.progress") throw new DOMException("full", "QuotaExceededError");
    Reflect.apply(write, this, [key, value]);
  });
};
const replaceWithFullStorage = async () => {
  const failing = failMarks();
  await settings().getByRole("button", { name: en.progress.replace, exact: true }).click();
  await expect.element(settings().getByText(en.progress.unavailable)).toBeVisible();
  failing.mockRestore();
};
const savedChoice = () =>
  JSON.parse(localStorage.getItem("atlas.saveChoice") ?? '{"mode":"latest"}');

test.each([en.progress.merge, en.progress.replace])(
  "%s keeps manual and previously imported quest marks when the journal was unread",
  async (action) => {
    const quest = `quest:${Q1}`;
    const crossing = `feature:${CROSSING}`;
    const prior = saveSource(
      { entries: { [quest]: "completed" } },
      {
        file: PROGRESS_FILE_SOURCE,
        imported: true,
      },
    );
    await Effect.runPromise(addImportedSave(prior));
    localStorage.setItem(
      "atlas.progress",
      JSON.stringify({
        version: 1,
        entries: { [quest]: FOUND, [crossing]: FOUND },
      }),
    );
    await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
    await openSettings();
    const partial = saveSource(
      { entries: { [crossing]: "discovered" } },
      {
        unread: [{ part: "journal", reason: "damaged" }],
      },
    );
    await chooseProgress(
      JSON.stringify(progressFileOf({ version: 1, entries: {} }, partial, "fixture")),
    );
    await settings().getByRole("button", { name: action, exact: true }).click();
    await expect
      .poll(async () => (await Effect.runPromise(readSaveSource))?.entries)
      .toEqual({ [quest]: "completed", [crossing]: "discovered" });
    await expect
      .poll(() => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries)
      .toEqual(
        action === en.progress.replace ? { [quest]: FOUND } : { [quest]: FOUND, [crossing]: FOUND },
      );
  },
);

test.each([en.progress.merge, en.progress.replace])(
  "%s retains unread parts even when the exported save has no entries",
  async (action) => {
    const unread = [{ part: "journal", reason: "damaged" }] as const;
    const partial = saveSource({}, { unread });
    await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
    await openSettings();
    await chooseProgress(
      JSON.stringify(progressFileOf({ version: 1, entries: {} }, partial, "fixture")),
    );
    await settings().getByRole("button", { name: action, exact: true }).click();
    await expect
      .poll(async () => (await Effect.runPromise(readSaveSource))?.label.unread)
      .toEqual(unread);
    await expect.element(settings().getByText(/except the journal/u)).toBeVisible();
  },
);

test("a Replace with a save whose marks cannot be written puts the stored save and its pin back", async () => {
  await Effect.runPromise(writeSaveSource(saveSource()));
  const marks = JSON.stringify({ version: 1, entries: { [`quest:${Q1}`]: FOUND } });
  localStorage.setItem("atlas.progress", marks);
  await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
  await openSettings();
  await chooseProgress(progressText([`feature:${CROSSING}`], true));
  await replaceWithFullStorage();
  expect((await Effect.runPromise(readSaveSource))?.label.file).toBe("QuickSave_1.sav");
  expect(await Effect.runPromise(readImportedSaves)).toEqual([]);
  expect(savedChoice()).toEqual({ mode: "latest" });
  expect(localStorage.getItem("atlas.progress")).toBe(marks);
});

test("a Replace without a save whose marks cannot be written keeps the progress file's save", async () => {
  await open("/fixture-land", folderStub({ _tag: "Unsupported" }));
  await openSettings();
  await chooseProgress(progressText([`quest:${Q1}`], true));
  await settings().getByRole("button", { name: en.progress.merge, exact: true }).click();
  // The save reaches IndexedDB before the import writes the manual marks.
  await expect
    .poll(() => Effect.runPromise(readSaveSource).then((source) => source?.label.file))
    .toBe(PROGRESS_FILE_SOURCE);
  // The merge writes the source and manual marks under separate locks.
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries)
    .toEqual({ [`quest:${Q1}`]: FOUND });
  const marks = localStorage.getItem("atlas.progress");
  expect(JSON.parse(marks ?? "null")).toEqual({ version: 1, entries: { [`quest:${Q1}`]: FOUND } });
  const pinned = savedChoice();
  expect(pinned.mode).toBe("pinned");
  const imported = await Effect.runPromise(readImportedSaves);
  await chooseProgress(progressText([`feature:${CROSSING}`], false));
  await replaceWithFullStorage();
  expect((await Effect.runPromise(readSaveSource))?.label.file).toBe(PROGRESS_FILE_SOURCE);
  expect(await Effect.runPromise(readImportedSaves)).toEqual(imported);
  expect(savedChoice()).toEqual(pinned);
  expect(localStorage.getItem("atlas.progress")).toBe(marks);
});
