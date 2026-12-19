import { clear, get } from "idb-keyval";
import { Effect, Layer, ManagedRuntime, Schema, Stream } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { RegionId } from "../../src/data/schema.ts";
import { SaveDecoder, SaveDecoderLive, decoderLayer } from "../../src/saves/decoder-client.ts";
import {
  FolderTimings,
  SAVE_FOLDER_KEY,
  SaveFolder,
  SaveFolderLive,
  SaveJoin,
  type FolderStatus,
  type SaveListing,
  SaveStoreLive,
  type SyncEvent,
} from "../../src/saves/folder.ts";
import { SAVE_FILE_LIMIT } from "../../src/saves/formats/sav3.ts";
import type { SaveJoinIndex, SaveLabelRead } from "../../src/saves/progress.ts";
import {
  IMPORTED_SAVES_KEY,
  readImportedSaves,
  readSaveLabels,
  readSaveSource,
  SAVE_LABELS_KEY,
  saveLabelKey,
  saveSourceAtom,
  writeSaveLabels,
} from "../../src/saves/save-store.ts";
import { FIXTURE_SAVE, type SaveSpec, writeSave } from "../../tools/fixtures/save.ts";
import { holdTimers, wait } from "../browser.ts";
import { readListing } from "./folder-stub.ts";

const FIXTURE_WORLD = "levels/fixture_land/fixture_land.w2w";
const FIXTURE_REGION = Schema.decodeSync(RegionId)("fixture-land");
const OTHER_PLAYTHROUGH = "fedcba9876543210";

const index: SaveJoinIndex = {
  featuresByTag: new Map(),
  containersByTag: new Map(),
  containersByFact: new Map(),
  factOnly: new Set(),
  herbsByTag: new Map(),
  quests: new Set(),
  objectives: new Set(),
  cardsByIndex: new Map(),
  regionsByWorld: new Map([[FIXTURE_WORLD, FIXTURE_REGION]]),
  untracked: new Set(),
  evidence: () => true,
};
const FakeJoin = Layer.succeed(SaveJoin)(
  SaveJoin.of({
    index: Effect.succeed(index),
    regions: Effect.succeed(index.regionsByWorld),
    atlasBuild: Effect.succeed("build-1"),
  }),
);

// Distinct paddings give distinct sizes, which the gated worker reports.
const save = (overrides: Partial<SaveSpec> = {}): Uint8Array =>
  writeSave({ ...FIXTURE_SAVE, ...overrides });
const truncated = (bytes: Uint8Array): Uint8Array => bytes.slice(0, bytes.length - 16);

// File.lastModified has millisecond resolution: the next write lands on a later millisecond, so
// "newest" stays unambiguous.
const writeFile = async (dir: FileSystemDirectoryHandle, name: string, bytes: Uint8Array) => {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(new Uint8Array(bytes));
  await writable.close();
  const { lastModified } = await handle.getFile();
  await expect.poll(() => Date.now(), { interval: 1 }).toBeGreaterThan(lastModified);
  return handle;
};

// Chromium's move() on an origin-private file, which TypeScript's DOM library leaves out.
interface MovableHandle extends FileSystemFileHandle {
  move(name: string): Promise<void>;
}
const isMovable = (handle: FileSystemFileHandle): handle is MovableHandle => "move" in handle;

// A stand-in for Chromium's experimental FileSystemObserver: the test fires its callback.
class StubObserver {
  static current: StubObserver | undefined;
  observed = false;
  readonly callback: (records: ReadonlyArray<unknown>) => void;
  constructor(callback: (records: ReadonlyArray<unknown>) => void) {
    this.callback = callback;
    StubObserver.current = this;
  }
  observe(): Promise<void> {
    this.observed = true;
    return Promise.resolve();
  }
  disconnect(): void {
    this.observed = false;
  }
}
const changed = () => StubObserver.current?.callback([{ type: "modified" }]);

// Chromium's permission methods, replaced for the restored-handle and revoked tests.
const PERMISSION_METHODS = ["queryPermission", "requestPermission"] as const;
const savedPermissions = PERMISSION_METHODS.map(
  (name) => [name, Object.getOwnPropertyDescriptor(FileSystemHandle.prototype, name)] as const,
);
const setPermission = (name: (typeof PERMISSION_METHODS)[number], state: PermissionState) =>
  Object.defineProperty(FileSystemHandle.prototype, name, {
    configurable: true,
    writable: true,
    value: () => Promise.resolve(state),
  });

let visibility: DocumentVisibilityState = "visible";
const setVisibility = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
};

const DEBOUNCE_MS = 100;
const TIMINGS = {
  debounce: `${DEBOUNCE_MS} millis`,
  retryDelay: "30 millis",
  retryCount: 3,
  pollInterval: "10 seconds",
  fallbackLimit: 5,
} satisfies FolderTimings;

// Every arrayBuffer() call on a File, by name: a save read.
let reads: Array<string> = [];
let root: FileSystemDirectoryHandle;
let dir: FileSystemDirectoryHandle;
let folderCount = 0;
const runtimes: Array<ManagedRuntime.ManagedRuntime<SaveFolder | SaveDecoder, never>> = [];

beforeEach(async () => {
  localStorage.clear();
  await clear();
  root = await navigator.storage.getDirectory();
  folderCount += 1;
  dir = await root.getDirectoryHandle(`saves-${folderCount}`, { create: true });
  vi.stubGlobal("showDirectoryPicker", () => Promise.resolve(dir));
  vi.stubGlobal("FileSystemObserver", StubObserver);
  StubObserver.current = undefined;
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  reads = [];
  vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (this: Blob) {
    if (this instanceof File) reads.push(this.name);
    // Response reads the blob without the spied method.
    return new Response(this).arrayBuffer();
  });
});

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "visibilityState");
  for (const [name, descriptor] of savedPermissions) {
    if (descriptor === undefined) Reflect.deleteProperty(FileSystemHandle.prototype, name);
    else Object.defineProperty(FileSystemHandle.prototype, name, descriptor);
  }
  await root.removeEntry(`saves-${folderCount}`, { recursive: true });
});

interface Harness {
  readonly folder: SaveFolder["Service"];
  readonly firstSync: Promise<void>;
  readonly events: Array<SyncEvent>;
  readonly status: () => FolderStatus | undefined;
  readonly listing: () => ReadonlyArray<SaveListing>;
  readonly lists: Array<ReadonlyArray<SaveListing>>;
  readonly run: <A, E>(effect: Effect.Effect<A, E, SaveFolder | SaveDecoder>) => Promise<A>;
}

const start = async (
  options: {
    readonly decoder?: Layer.Layer<SaveDecoder>;
    readonly timings?: Partial<FolderTimings>;
  } = {},
): Promise<Harness> => {
  const decoder = options.decoder ?? SaveDecoderLive;
  const layer = Layer.merge(
    SaveFolderLive.pipe(
      Layer.provide(Layer.mergeAll(decoder, SaveStoreLive, FakeJoin)),
      Layer.provide(AtomRegistry.layer),
      Layer.provide(Layer.succeed(FolderTimings)({ ...TIMINGS, ...options.timings })),
    ),
    decoder,
  );
  const runtime = ManagedRuntime.make(layer);
  runtimes.push(runtime);
  const folder = await runtime.runPromise(Effect.flatMap(SaveFolder, Effect.succeed));
  const events: Array<SyncEvent> = [];
  const lists: Array<ReadonlyArray<SaveListing>> = [];
  let status: FolderStatus | undefined;
  // A cold decoder worker can take longer than a poll to start.
  const firstSync = new Promise<void>((resolve) => {
    runtime.runFork(
      Stream.runForEach(folder.syncs, (event) =>
        Effect.sync(() => {
          events.push(event);
          if (event._tag === "Synced") resolve();
        }),
      ),
    );
  });
  runtime.runFork(Stream.runForEach(folder.status, (next) => Effect.sync(() => (status = next))));
  runtime.runFork(Stream.runForEach(folder.list, (next) => Effect.sync(() => lists.push(next))));
  // The status and the listing give a new subscriber their current values.
  await expect.poll(() => status !== undefined && lists.length > 0).toBe(true);
  return {
    folder,
    firstSync,
    events,
    lists,
    status: () => status,
    listing: () => lists.at(-1) ?? [],
    run: (effect) => runtime.runPromise(effect),
  };
};

const synced = (events: ReadonlyArray<SyncEvent>) =>
  events.flatMap((event) => (event._tag === "Synced" ? [event.source.label.file] : []));
const expectFirstSync = async (harness: Harness, file: string) => {
  await harness.firstSync;
  expect(synced(harness.events)).toEqual([file]);
};
const storedSource = () => Effect.runPromise(readSaveSource);
const storedChoice = (): unknown => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "null");
const listingOf = (harness: Harness, file: string): SaveListing => {
  const listing = harness.listing().find((row) => row.file === file);
  if (listing === undefined) throw new Error(`${file} is not listed`);
  return listing;
};
const readsOf = (file: string) => reads.filter((name) => name === file).length;
const settled = (harness: Harness) =>
  expect
    .poll(
      () =>
        harness.listing().length > 0 &&
        harness.listing().every((row) => row.read._tag !== "Pending"),
    )
    .toBe(true);
// Each wait for the page to become visible again adds a fresh `visibilitychange` listener.
const visibilityWaits = () => {
  const added = vi.spyOn(document, "addEventListener");
  return () => added.mock.calls.filter(([type]) => type === "visibilitychange").length;
};
const linked = async (harness: Harness) => {
  await harness.run(harness.folder.link);
  await expect.poll(() => harness.status()?._tag).toBe("Watching");
};

describe("latest mode", () => {
  test("unlinking stops folder reads, including when the page becomes visible again", async () => {
    const harness = await start();
    for (let cycle = 0; cycle < 10; cycle++) {
      await linked(harness);
      const observer = StubObserver.current;
      expect(observer?.observed).toBe(true);
      await harness.run(harness.folder.unlink);
      expect(observer?.observed).toBe(false);
    }
    expect(harness.status()).toEqual({ _tag: "Unlinked" });
    expect(await get(SAVE_FOLDER_KEY)).toBeUndefined();
    const listed = vi.spyOn(dir, "values");
    setVisibility("hidden");
    await writeFile(dir, "AutoSave_1.sav", save());
    setVisibility("visible");
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    // Kept: an unlinked folder has no listener left to show that it saw the event.
    await wait(300);
    expect(listed).not.toHaveBeenCalled();
    expect(harness.listing()).toEqual([]);
    expect(await storedSource()).toBeUndefined();
  });

  test("a hidden observer leaves changed autosaves for one scan on return", async () => {
    const harness = await start();
    const file = "AutoSave_1.sav";
    await writeFile(dir, file, save());
    await linked(harness);
    await expectFirstSync(harness, file);
    setVisibility("hidden");
    await writeFile(dir, file, save({ padding: 100 }));
    const listed = vi.spyOn(dir, "values");
    for (let i = 0; i < 100; i++) changed();
    // Kept: a hidden observer drops the change and leaves nothing to wait for.
    await wait(300);
    expect(listed).not.toHaveBeenCalled();
    setVisibility("visible");
    await expect.poll(() => synced(harness.events)).toEqual([file, file]);
    expect(Object.keys(await Effect.runPromise(readSaveLabels))).toHaveLength(1);
  });

  test("a restored page catches a hidden write without a second visibility event", async () => {
    const harness = await start();
    const file = "AutoSave_1.sav";
    await linked(harness);
    setVisibility("hidden");
    await writeFile(dir, file, save());
    changed();
    visibility = "visible";
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await expectFirstSync(harness, file);
  });

  test("a missing file and a truncated replacement keep their last labels", async () => {
    const harness = await start();
    const missing = "ManualSave_1.sav";
    const replaced = "AutoSave_2.sav";
    await writeFile(dir, missing, save());
    await writeFile(dir, replaced, save({ padding: 100 }));
    await linked(harness);
    await settled(harness);
    const before = await Effect.runPromise(readSaveLabels);
    expect(Object.keys(before)).toHaveLength(2);
    await dir.removeEntry(missing);
    await writeFile(dir, replaced, truncated(save({ padding: 200 })));
    changed();
    await expect.poll(() => harness.events.at(-1)?._tag).toBe("KeptLast");
    expect(await Effect.runPromise(readSaveLabels)).toEqual(before);
    await writeFile(dir, replaced, save({ padding: 300 }));
    changed();
    await expect.poll(() => synced(harness.events)).toEqual([replaced, replaced]);
    const after = Object.keys(await Effect.runPromise(readSaveLabels));
    expect(after).toHaveLength(2);
    expect(after.filter((key) => key in before)).toEqual([expect.stringContaining(missing)]);
  });

  test("a save written under a temporary name and moved over gives one Synced after the debounce", async () => {
    const harness = await start();
    await linked(harness);
    expect(harness.status()).toEqual({ _tag: "Watching", name: dir.name, mode: "observe" });
    await expect.poll(() => harness.events).toEqual([{ _tag: "Empty" }]);
    const temporary = await writeFile(dir, "AutoSave_1.sav.tmp", save());
    const debounce = holdTimers(DEBOUNCE_MS);
    changed();
    await expect.poll(debounce.pending).toBe(1);
    if (!isMovable(temporary)) throw new Error("this browser cannot move an origin-private file");
    await temporary.move("AutoSave_1.sav");
    changed();
    // The rename replaces the first timer. Only one refresh can follow the two changes.
    await expect.poll(debounce.scheduled).toBe(2);
    expect(debounce.pending()).toBe(1);
    debounce.run();
    await expectFirstSync(harness, "AutoSave_1.sav");
    expect(harness.events.map(({ _tag }) => _tag)).toEqual(["Empty", "Synced"]);
    expect((await storedSource())?.label).toMatchObject({ file: "AutoSave_1.sav", level: 12 });
  });

  test("a truncated save from a newer game is retried three times, then the next older save of the playthrough is used", async () => {
    await writeFile(dir, "AutoSave_0.sav", save());
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_0.sav");
    await writeFile(dir, "ManualSave_0.sav", save());
    await writeFile(dir, "AutoSave_1.sav", save({ padding: 100 }));
    await writeFile(dir, "QuickSave_2.sav", truncated(save({ padding: 200, gameVersion: 30 })));
    changed();
    await expect.poll(() => synced(harness.events)).toEqual(["AutoSave_0.sav", "AutoSave_1.sav"]);
    // One read and three retries; the label reads leave a truncated save alone.
    expect(readsOf("QuickSave_2.sav")).toBe(4);
    // Labels are read newest first, so reaching this older save proves the reader passed it.
    await expect.poll(() => listingOf(harness, "ManualSave_0.sav").read._tag).toBe("Read");
    expect(readsOf("QuickSave_2.sav")).toBe(4);
    expect(harness.events[1]).toMatchObject({
      _tag: "Skipped",
      file: "QuickSave_2.sav",
      error: { _tag: "CorruptSave", truncated: true },
    });
    expect(listingOf(harness, "QuickSave_2.sav").read._tag).toBe("Pending");
    await writeFile(dir, "QuickSave_2.sav", save({ padding: 200, gameVersion: 30 }));
    changed();
    await expect.poll(() => synced(harness.events).at(-1)).toBe("QuickSave_2.sav");
    expect(listingOf(harness, "QuickSave_2.sav").read._tag).toBe("Read");
  });

  test("a truncated newest save over another playthrough's save keeps the last source", async () => {
    await writeFile(dir, "AutoSave_0.sav", save());
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_0.sav");
    await writeFile(dir, "AutoSave_1.sav", save({ playthrough: OTHER_PLAYTHROUGH }));
    await writeFile(dir, "QuickSave_2.sav", truncated(save({ padding: 200 })));
    changed();
    await expect
      .poll(() => harness.events.at(-1))
      .toEqual({ _tag: "KeptLast", reason: "other-playthrough" });
    expect(synced(harness.events)).toEqual(["AutoSave_0.sav"]);
    expect((await storedSource())?.label.file).toBe("AutoSave_0.sav");
  });

  test.each([
    { saveVersion: 65, tag: "UnsupportedSaveVersion", label: "Unsupported" },
    { saveVersion: 70, tag: "SaveFromNewerGame", label: "NewerGame" },
  ])(
    "the newest save is skipped once without retry at version $saveVersion",
    async ({ saveVersion, tag, label }) => {
      const older = await writeFile(dir, "ManualSave_0.sav.tmp", save());
      await writeFile(dir, "AutoSave_1.sav", save());
      const harness = await start();
      await linked(harness);
      await expectFirstSync(harness, "AutoSave_1.sav");
      // A rename preserves the older timestamp, so only the label pass will read this file.
      if (!isMovable(older)) throw new Error("this browser cannot move an origin-private file");
      await older.move("ManualSave_0.sav");
      await writeFile(dir, "AutoSave_2.sav", save({ saveVersion }));
      changed();
      await expect.poll(() => harness.events.length).toBe(2);
      expect(harness.events[1]).toMatchObject({
        _tag: "Skipped",
        file: "AutoSave_2.sav",
        error: { _tag: tag, saveVersion },
      });
      expect(listingOf(harness, "AutoSave_2.sav").read._tag).toBe(label);
      await expect.poll(() => listingOf(harness, "ManualSave_0.sav").read._tag).toBe("Read");
      expect(harness.events).toHaveLength(2);
      expect(readsOf("AutoSave_2.sav")).toBe(1);
      expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
    },
  );
});

describe("follow the newest save", () => {
  const atLevel = (level: number, padding = 0) =>
    save({ player: { ...FIXTURE_SAVE.player, level }, padding });

  test("Latest resolves to the newest save, and a newer save switches progress to it", async () => {
    // The oldest file is largest and the two autosaves have the same size.
    await writeFile(dir, "ManualSave_1.sav", atLevel(10, 100));
    await writeFile(dir, "QuickSave_2.sav", atLevel(11));
    await writeFile(dir, "AutoSave_3.sav", atLevel(12));
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_3.sav");
    expect((await storedSource())?.label).toMatchObject({ file: "AutoSave_3.sav", level: 12 });
    await writeFile(dir, "AutoSave_4.sav", atLevel(13));
    changed();
    await expect.poll(() => synced(harness.events)).toEqual(["AutoSave_3.sav", "AutoSave_4.sav"]);
    expect((await storedSource())?.label).toMatchObject({ file: "AutoSave_4.sav", level: 13 });
    await writeFile(dir, "QuickSave_5.sav", atLevel(14));
    changed();
    await expect.poll(async () => (await storedSource())?.label.file).toBe("QuickSave_5.sav");
    expect((await storedSource())?.label.level).toBe(14);
  });

  test("an unchanged scan reads no save again", async () => {
    vi.stubGlobal("FileSystemObserver", undefined);
    await writeFile(dir, "AutoSave_1.sav", save());
    await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 }));
    const harness = await start({ timings: { pollInterval: "30 millis" } });
    const listed = vi.spyOn(dir, "values");
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_2.sav");
    await settled(harness);
    const before = [...reads];
    const scans = listed.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listed.mock.calls.length).toBeGreaterThan(scans + 3);
    expect(reads).toEqual(before);
    expect(synced(harness.events)).toEqual(["AutoSave_2.sav"]);
  });

  test("the polling fallback follows a newer save", async () => {
    vi.stubGlobal("FileSystemObserver", undefined);
    await writeFile(dir, "AutoSave_1.sav", save());
    // Longer than the debounce, which each changed poll restarts.
    const harness = await start({ timings: { pollInterval: "300 millis" } });
    await linked(harness);
    expect(harness.status()).toEqual({ _tag: "Watching", name: dir.name, mode: "poll" });
    await expectFirstSync(harness, "AutoSave_1.sav");
    await writeFile(dir, "QuickSave_2.sav", save({ padding: 100 }));
    await expect.poll(() => synced(harness.events)).toEqual(["AutoSave_1.sav", "QuickSave_2.sav"]);
  });

  test("window focus checks the folder at once", async () => {
    vi.stubGlobal("FileSystemObserver", undefined);
    const harness = await start();
    const listed = vi.spyOn(dir, "values");
    await linked(harness);
    await expect.poll(() => listed.mock.calls.length).toBe(1);
    await writeFile(dir, "AutoSave_1.sav", save());
    window.dispatchEvent(new Event("focus"));
    await expectFirstSync(harness, "AutoSave_1.sav");
  });

  test("Link starts a new folder on Latest", async () => {
    localStorage.setItem(
      "atlas.saveChoice",
      JSON.stringify({ mode: "pinned", file: "Old.sav", size: 1, modified: 1, imported: true }),
    );
    await writeFile(dir, "AutoSave_1.sav", save());
    const harness = await start();
    await linked(harness);
    expect(storedChoice()).toEqual({ mode: "latest" });
    await expectFirstSync(harness, "AutoSave_1.sav");
  });

  test("Latest survives a reload and follows the save written meanwhile", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    const first = await start();
    await linked(first);
    await expectFirstSync(first, "AutoSave_1.sav");
    for (const runtime of runtimes.splice(0)) await runtime.dispose();

    await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 }));
    const harness = await start();
    await expect.poll(() => harness.status()?._tag).toBe("Watching");
    await expectFirstSync(harness, "AutoSave_2.sav");
    expect(storedChoice()).toEqual({ mode: "latest" });
  });

  test("a chosen save survives a reload and is not replaced by a newer one", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 }));
    const first = await start();
    await linked(first);
    await expectFirstSync(first, "AutoSave_2.sav");
    await first.run(first.folder.choose(listingOf(first, "AutoSave_1.sav")));
    for (const runtime of runtimes.splice(0)) await runtime.dispose();

    await writeFile(dir, "AutoSave_3.sav", save({ padding: 200 }));
    const harness = await start();
    await expect.poll(() => harness.status()?._tag).toBe("Watching");
    await settled(harness);
    expect(harness.listing().map((row) => row.file)).toContain("AutoSave_3.sav");
    expect(synced(harness.events)).toEqual([]);
    expect(storedChoice()).toMatchObject({ mode: "pinned", file: "AutoSave_1.sav" });
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
  });
});

describe("choose", () => {
  test("a pinned save stays while newer saves arrive, and a deleted pinned file keeps the source", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 }));
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_2.sav");
    const pinned = listingOf(harness, "AutoSave_1.sav");
    await harness.run(harness.folder.choose(pinned));
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
    expect(storedChoice()).toEqual({
      mode: "pinned",
      file: "AutoSave_1.sav",
      modified: pinned.modified,
      size: pinned.size,
    });

    await writeFile(dir, "AutoSave_3.sav", save({ padding: 200 }));
    changed();
    await expect.poll(() => harness.listing().map((row) => row.file)).toContain("AutoSave_3.sav");
    // The refresh reads the new save's label after its sync step.
    await settled(harness);
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
    expect(synced(harness.events)).not.toContain("AutoSave_3.sav");

    await dir.removeEntry("AutoSave_1.sav");
    changed();
    await expect
      .poll(() => harness.events.at(-1))
      .toEqual({ _tag: "KeptLast", reason: "pinned-file-gone" });
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
  });

  test("Manual marks only stops syncing and keeps the source; latest resumes", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_1.sav");
    await harness.run(harness.folder.choose("manual"));
    expect(storedChoice()).toEqual({ mode: "manual" });
    await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 }));
    changed();
    await expect.poll(() => harness.listing().map((row) => row.file)).toContain("AutoSave_2.sav");
    // The refresh reads the new save's label after its sync step.
    await settled(harness);
    expect(synced(harness.events)).toEqual(["AutoSave_1.sav"]);
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");

    await harness.run(harness.folder.choose("latest"));
    expect(storedChoice()).toEqual({ mode: "latest" });
    await expect.poll(() => synced(harness.events)).toEqual(["AutoSave_1.sav", "AutoSave_2.sav"]);
  });
});

describe("forget", () => {
  test.each(["latest", "pinned", "manual"] as const)(
    "from %s it unlinks, drops the source, the imported saves and the labels, and goes back to Latest",
    async (mode) => {
      await writeFile(dir, "AutoSave_1.sav", save());
      const harness = await start();
      await linked(harness);
      await expectFirstSync(harness, "AutoSave_1.sav");
      await settled(harness);
      await harness.run(
        harness.folder.importFile(new File([new Uint8Array(save())], "QuickSave_imported.sav")),
      );
      await harness.run(
        harness.folder.choose(mode === "pinned" ? listingOf(harness, "AutoSave_1.sav") : mode),
      );
      expect(StubObserver.current?.observed).toBe(true);
      await harness.run(harness.folder.forget);
      expect(StubObserver.current?.observed).toBe(false);
      expect(harness.status()).toEqual({ _tag: "Unlinked" });
      expect(harness.events.at(-1)).toEqual({ _tag: "Cleared" });
      expect(await storedSource()).toBeUndefined();
      expect(await get(IMPORTED_SAVES_KEY)).toBeUndefined();
      expect(await get(SAVE_LABELS_KEY)).toBeUndefined();
      expect(await get(SAVE_FOLDER_KEY)).toBeUndefined();
      expect(storedChoice()).toEqual({ mode: "latest" });
      // The next game save brings nothing back until the folder is linked again.
      const events = harness.events.length;
      await writeFile(dir, "AutoSave_2.sav", save());
      changed();
      // Kept: a forgotten folder has no observer left to show that it saw the change.
      await wait(300);
      expect(harness.events).toHaveLength(events);
      expect(await storedSource()).toBeUndefined();
    },
  );
});

describe("list", () => {
  const fill = async () => {
    await writeFile(dir, "CheckPoint_1.sav", save({ playthrough: OTHER_PLAYTHROUGH }));
    await writeFile(dir, "ManualSave_2.sav", save({ fault: { _tag: "NameZero" } }));
    await writeFile(dir, "QuickSave_3.sav", save({ saveVersion: 65 }));
    await writeFile(dir, "QuickSave_3.json", new TextEncoder().encode("{}"));
    await writeFile(dir, "QuickSave_3.png", new Uint8Array([137, 80, 78, 71]));
    await writeFile(dir, "AutoSave_4.sav", save({ padding: 100 }));
  };

  test("every .sav is listed newest first and pending, then labelled newest first", async () => {
    await fill();
    const harness = await start();
    await linked(harness);
    await settled(harness);
    const first = harness.lists.find((rows) => rows.length > 0) ?? [];
    expect(first.map(({ file, kind, read }) => [file, kind, read._tag])).toEqual([
      ["AutoSave_4.sav", "auto", "Pending"],
      ["QuickSave_3.sav", "quick", "Pending"],
      ["ManualSave_2.sav", "manual", "Pending"],
      ["CheckPoint_1.sav", "checkpoint", "Pending"],
    ]);
    // The order in which each save's label arrived.
    const labelled: Array<string> = [];
    for (const rows of harness.lists) {
      for (const row of rows) {
        if (row.read._tag !== "Pending" && !labelled.includes(row.file)) labelled.push(row.file);
      }
    }
    expect(labelled).toEqual([
      "AutoSave_4.sav",
      "QuickSave_3.sav",
      "ManualSave_2.sav",
      "CheckPoint_1.sav",
    ]);
    const reads = Object.fromEntries(harness.listing().map(({ file, read }) => [file, read]));
    expect(reads["AutoSave_4.sav"]).toMatchObject({
      _tag: "Read",
      label: { level: 12, region: FIXTURE_REGION, playthrough: FIXTURE_SAVE.playthrough },
    });
    expect(reads["QuickSave_3.sav"]).toEqual({ _tag: "Unsupported", saveVersion: 65 });
    expect(reads["ManualSave_2.sav"]).toEqual({ _tag: "Corrupt" });
    expect(reads["CheckPoint_1.sav"]).toMatchObject({
      _tag: "Read",
      label: { playthrough: OTHER_PLAYTHROUGH },
    });
  });

  test("a second link reads none of the labelled saves again, and a changed file is read again", async () => {
    await fill();
    const harness = await start();
    await linked(harness);
    await settled(harness);
    await harness.run(harness.folder.unlink);
    expect(harness.status()).toEqual({ _tag: "Unlinked" });
    await expect.poll(() => harness.listing()).toEqual([]);
    reads = [];

    await linked(harness);
    await settled(harness);
    // Kept: the stored labels settle the listing at once, and the sync that reads nothing after
    // it leaves no mark.
    await wait(200);
    expect(reads).toEqual([]);

    await writeFile(dir, "ManualSave_2.sav", save({ padding: 300 }));
    changed();
    await expect.poll(() => listingOf(harness, "ManualSave_2.sav").read._tag).toBe("Read");
    expect(reads).toEqual(["ManualSave_2.sav"]);
  });

  test("a save's playthrough groups it: the current playthrough's saves come first", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    await writeFile(dir, "AutoSave_2.sav", save({ playthrough: OTHER_PLAYTHROUGH }));
    await writeFile(dir, "AutoSave_3.sav", save({ padding: 100 }));
    const harness = await start();
    await linked(harness);
    await settled(harness);
    expect(harness.listing().map(({ file }) => file)).toEqual([
      "AutoSave_3.sav",
      "AutoSave_1.sav",
      "AutoSave_2.sav",
    ]);
  });
});

// A label an earlier version of the app stored for this exact file.
const storeFailure = async (
  handle: FileSystemFileHandle,
  failure: Exclude<SaveLabelRead, { _tag: "Read" }> = { _tag: "Corrupt" },
) => {
  const file = await handle.getFile();
  const key = saveLabelKey({ file: file.name, size: file.size, modified: file.lastModified });
  await Effect.runPromise(writeSaveLabels({ [key]: failure }));
  return key;
};
const rowsOf = (harness: Harness, file: string) =>
  harness.lists.flatMap((rows) => rows.filter((row) => row.file === file));

describe("failure labels from an earlier visit", () => {
  test("a stored Corrupt save that now decodes is read again, labelled Read and synced", async () => {
    await writeFile(dir, "AutoSave_1.sav", save({ playthrough: OTHER_PLAYTHROUGH }));
    const first = await start();
    await linked(first);
    await expectFirstSync(first, "AutoSave_1.sav");
    for (const runtime of runtimes.splice(0)) await runtime.dispose();

    const key = await storeFailure(await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 })));
    const harness = await start();
    await expectFirstSync(harness, "AutoSave_2.sav");
    expect(harness.events.map(({ _tag }) => _tag)).toEqual(["Synced"]);
    await settled(harness);
    expect(listingOf(harness, "AutoSave_2.sav").read).toMatchObject({
      _tag: "Read",
      label: { level: 12, region: FIXTURE_REGION },
    });
    // The stored label shows until the new read replaces it: never Pending.
    expect(rowsOf(harness, "AutoSave_2.sav").map(({ read }) => read._tag)).not.toContain("Pending");
    expect(await storedSource()).toMatchObject({
      label: { file: "AutoSave_2.sav" },
      snapshot: { playthrough: FIXTURE_SAVE.playthrough, player: { level: 12 } },
      atlasBuild: "build-1",
      player: { region: FIXTURE_REGION },
    });
    expect((await Effect.runPromise(readSaveLabels))[key]?._tag).toBe("Read");
    expect(readsOf("AutoSave_2.sav")).toBe(1);
  });

  test("the newest save replaces an older one even with an unread journal", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    const first = await start();
    await linked(first);
    await expectFirstSync(first, "AutoSave_1.sav");
    expect((await storedSource())?.snapshot?.journal).toHaveLength(FIXTURE_SAVE.journal.length);
    for (const runtime of runtimes.splice(0)) await runtime.dispose();

    const partial = save({ fault: { _tag: "ListSize", list: "journal", size: 0 } });
    const key = await storeFailure(await writeFile(dir, "AutoSave_2.sav", partial));
    const harness = await start();
    await expectFirstSync(harness, "AutoSave_2.sav");
    await settled(harness);
    const source = await storedSource();
    expect(source?.snapshot?.unread).toEqual([{ part: "journal", reason: "damaged" }]);
    expect(source?.snapshot).not.toHaveProperty("journal");
    expect((await Effect.runPromise(readSaveLabels))[key]?._tag).toBe("Read");
  });

  test("a stored failure is read after the unlabelled saves, once per page", async () => {
    await writeFile(dir, "CheckPoint_1.sav", save());
    await storeFailure(await writeFile(dir, "ManualSave_2.sav", save({ padding: 200 })), {
      _tag: "Unsupported",
      saveVersion: FIXTURE_SAVE.saveVersion,
    });
    await writeFile(dir, "AutoSave_3.sav", save({ padding: 100 }));
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_3.sav");
    await settled(harness);
    await expect.poll(() => listingOf(harness, "ManualSave_2.sav").read._tag).toBe("Read");
    expect(reads).toEqual(["AutoSave_3.sav", "CheckPoint_1.sav", "ManualSave_2.sav"]);
    expect(rowsOf(harness, "ManualSave_2.sav")[0]?.read._tag).toBe("Unsupported");
    await harness.run(harness.folder.choose(listingOf(harness, "ManualSave_2.sav")));
    expect(storedChoice()).toMatchObject({ mode: "pinned", file: "ManualSave_2.sav" });
    expect((await storedSource())?.label.file).toBe("ManualSave_2.sav");
  });

  test.each<Exclude<SaveLabelRead, { _tag: "Read" }>>([
    { _tag: "Corrupt" },
    { _tag: "Unsupported", saveVersion: 70 },
  ])(
    "a stored $_tag label of a save from a newer game becomes NewerGame, unreported",
    async (failure) => {
      await writeFile(dir, "AutoSave_1.sav", save());
      const newer = save({
        gameVersion: 30,
        fault: { _tag: "NameZero" },
        padding: 100,
      });
      const key = await storeFailure(await writeFile(dir, "AutoSave_2.sav", newer), failure);
      const harness = await start();
      await linked(harness);
      await expectFirstSync(harness, "AutoSave_1.sav");
      await settled(harness);
      await expect
        .poll(() => listingOf(harness, "AutoSave_2.sav").read)
        .toEqual({ _tag: "NewerGame" });
      expect(rowsOf(harness, "AutoSave_2.sav")[0]?.read).toEqual(failure);
      expect((await Effect.runPromise(readSaveLabels))[key]).toEqual({ _tag: "NewerGame" });
      expect(harness.events.map(({ _tag }) => _tag)).toEqual(["Synced"]);
      expect(readsOf("AutoSave_2.sav")).toBe(1);
    },
  );

  test("an interrupted label upgrade resumes without reporting the save again", async () => {
    const file = "AutoSave_2.sav";
    const key = await storeFailure(await writeFile(dir, file, save({ saveVersion: 70 })));
    const harness = await start();
    // Hold the label write until the folder has stopped watching.
    await navigator.locks.request("atlas.saveSource", async () => {
      await linked(harness);
      await expect
        .poll(async () =>
          (await navigator.locks.query()).pending?.some((lock) => lock.name === "atlas.saveSource"),
        )
        .toBe(true);
      await harness.run(harness.folder.unlink);
    });
    await linked(harness);
    await expect.poll(() => harness.events.at(-1)?._tag).toBe("KeptLast");
    expect(listingOf(harness, file).read).toEqual({ _tag: "NewerGame" });
    expect((await Effect.runPromise(readSaveLabels))[key]).toEqual({ _tag: "NewerGame" });
    expect(harness.events.map(({ _tag }) => _tag)).toEqual(["KeptLast"]);
  });

  test("an unchanged failure now seen as truncated is checked just once, even across relinks", async () => {
    const file = "AutoSave_2.sav";
    await writeFile(dir, "AutoSave_1.sav", save());
    await storeFailure(await writeFile(dir, file, truncated(save())));
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_1.sav");
    expect(readsOf(file)).toBe(1);
    await harness.run(harness.folder.unlink);
    await dir.removeEntry("AutoSave_1.sav");
    await linked(harness);
    await expect.poll(() => harness.events.at(-1)?._tag).toBe("KeptLast");
    expect(readsOf(file)).toBe(1);
    expect(listingOf(harness, file).read._tag).toBe("Corrupt");
  });

  test("a stored failure that still fails keeps its label, is not reported again and is read once", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    await storeFailure(
      await writeFile(dir, "AutoSave_2.sav", save({ fault: { _tag: "NameZero" }, padding: 100 })),
    );
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_1.sav");
    await settled(harness);
    expect(listingOf(harness, "AutoSave_2.sav").read).toEqual({ _tag: "Corrupt" });
    expect(rowsOf(harness, "AutoSave_2.sav").map(({ read }) => read._tag)).not.toContain("Pending");
    expect(harness.events.map(({ _tag }) => _tag)).toEqual(["Synced"]);
    expect(readsOf("AutoSave_2.sav")).toBe(1);

    await harness.run(harness.folder.unlink);
    await linked(harness);
    await settled(harness);
    // Kept: a second read would come after the listing settles.
    await wait(200);
    expect(readsOf("AutoSave_2.sav")).toBe(1);
  });
});

describe("without folder access", () => {
  test("an import is added to the imported saves and pinned; choosing it again pins it", async () => {
    vi.stubGlobal("showDirectoryPicker", undefined);
    const harness = await start();
    expect(harness.status()).toEqual({ _tag: "Unsupported" });
    const file = new File([new Uint8Array(save())], "ManualSave_1.sav", { lastModified: 5000 });
    const source = await harness.run(harness.folder.importFile(file));
    await expect.poll(() => harness.events.at(-1)).toEqual({ _tag: "Synced", source });
    expect(source.label).toMatchObject({ file: "ManualSave_1.sav", imported: true, level: 12 });
    expect((await Effect.runPromise(readImportedSaves)).map(({ label }) => label.file)).toEqual([
      "ManualSave_1.sav",
    ]);
    expect(storedChoice()).toMatchObject({
      mode: "pinned",
      file: "ManualSave_1.sav",
      imported: true,
    });

    await harness.run(harness.folder.choose("manual"));
    await expect.poll(() => harness.events.at(-1)).toEqual({ _tag: "Cleared" });
    await harness.run(harness.folder.choose(readListing(source)));
    expect(storedChoice()).toMatchObject({
      mode: "pinned",
      file: "ManualSave_1.sav",
      imported: true,
    });
  });

  test("an import of 64 MiB and one byte fails with FileTooLarge before arrayBuffer()", async () => {
    const harness = await start();
    const file = new File([new Uint8Array(SAVE_FILE_LIMIT + 1)], "Huge.sav");
    const read = vi.spyOn(file, "arrayBuffer");
    const error = await harness.run(Effect.flip(harness.folder.importFile(file)));
    expect(error).toMatchObject({ _tag: "FileTooLarge", size: SAVE_FILE_LIMIT + 1 });
    expect(read).not.toHaveBeenCalled();
    expect(reads).toEqual([]);
  });
});

describe("permission", () => {
  test("a restored handle needing permission shows the stored source, and reconnect resumes", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    const first = await start();
    await linked(first);
    await expectFirstSync(first, "AutoSave_1.sav");
    for (const runtime of runtimes.splice(0)) await runtime.dispose();

    setPermission("queryPermission", "prompt");
    const harness = await start();
    await expect.poll(() => harness.status()).toEqual({ _tag: "NeedsPermission", name: dir.name });
    expect(harness.listing()).toEqual([]);
    const registry = AtomRegistry.make();
    registry.mount(saveSourceAtom);
    await expect
      .poll(() => {
        const result = registry.get(saveSourceAtom);
        return AsyncResult.isSuccess(result) ? result.value?.label.file : undefined;
      })
      .toBe("AutoSave_1.sav");
    registry.dispose();

    await writeFile(dir, "AutoSave_2.sav", save({ padding: 100 }));
    setPermission("requestPermission", "granted");
    setPermission("queryPermission", "granted");
    await harness.run(harness.folder.reconnect);
    await expect.poll(() => harness.status()?._tag).toBe("Watching");
    await expectFirstSync(harness, "AutoSave_2.sav");
  });

  test("a revoked permission stops watching and forgets the handle; the source stays", async () => {
    await writeFile(dir, "AutoSave_1.sav", save());
    const harness = await start();
    await linked(harness);
    await expectFirstSync(harness, "AutoSave_1.sav");
    expect(await get(SAVE_FOLDER_KEY)).toBeInstanceOf(FileSystemDirectoryHandle);
    setPermission("queryPermission", "denied");
    changed();
    await expect.poll(() => harness.status()).toEqual({ _tag: "Unlinked" });
    expect(harness.listing()).toEqual([]);
    expect(StubObserver.current?.observed).toBe(false);
    expect(await get(SAVE_FOLDER_KEY)).toBeUndefined();
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
  });
});

describe("polling", () => {
  test("no poll runs while the tab is hidden", async () => {
    vi.stubGlobal("FileSystemObserver", undefined);
    const harness = await start({ timings: { pollInterval: "50 millis" } });
    const listed = vi.spyOn(dir, "values");
    const waits = visibilityWaits();
    setVisibility("hidden");
    await linked(harness);
    expect(harness.status()).toEqual({ _tag: "Watching", name: dir.name, mode: "poll" });
    await expect.poll(() => listed.mock.calls.length).toBe(1);
    // The visibility check and the hidden poll both wait for the page to show again.
    await expect.poll(waits).toBe(2);
    expect(listed.mock.calls.length).toBe(1);
    setVisibility("visible");
    await expect.poll(() => listed.mock.calls.length).toBeGreaterThan(1);
  });

  test("becoming visible polls once, and a poll finds a new save", async () => {
    vi.stubGlobal("FileSystemObserver", undefined);
    const harness = await start();
    const listed = vi.spyOn(dir, "values");
    await linked(harness);
    await expect.poll(() => listed.mock.calls.length).toBe(1);
    setVisibility("hidden");
    await writeFile(dir, "AutoSave_1.sav", save());
    setVisibility("visible");
    await expect.poll(() => listed.mock.calls.length).toBeGreaterThanOrEqual(2);
    await expectFirstSync(harness, "AutoSave_1.sav");
    // One check on becoming visible and one refresh after the debounce; no 10 s poll yet.
    expect(listed.mock.calls.length).toBe(3);
  });
});

// The gated worker posts "start" with the file's size before each decode and waits for "open".
describe("one decode at a time", () => {
  const gate = () => {
    const channel = new BroadcastChannel("atlas-decoder-gate");
    onTestFinished(() => channel.close());
    const started: Array<number> = [];
    let auto = false;
    const firstStart = new Promise<void>((resolve) => {
      channel.onmessage = (
        event: MessageEvent<{ readonly event: string; readonly size: number }>,
      ) => {
        if (event.data.event !== "start") return;
        started.push(event.data.size);
        resolve();
        if (auto) channel.postMessage("open");
      };
    });
    return {
      firstStart,
      started,
      open: () => channel.postMessage("open"),
      openAll: () => {
        auto = true;
        channel.postMessage("open");
      },
    };
  };
  const gatedDecoder = () =>
    decoderLayer(
      () => new Worker(new URL("./gated-decoder.worker.ts", import.meta.url), { type: "module" }),
    );

  test("a replacement waits for the next scan while the old listing keeps its failure", async () => {
    const control = gate();
    const file = "ManualSave_2.sav";
    await storeFailure(await writeFile(dir, "CheckPoint_1.sav", save()));
    await storeFailure(await writeFile(dir, file, save({ padding: 100 })));
    await writeFile(dir, "AutoSave_3.sav", save({ padding: 200 }));
    const harness = await start({ decoder: gatedDecoder() });
    await linked(harness);
    await control.firstStart;
    await writeFile(dir, file, save({ padding: 300 }));
    control.openAll();
    await expect.poll(() => listingOf(harness, "CheckPoint_1.sav").read._tag).toBe("Read");
    expect(rowsOf(harness, file).map(({ read }) => read._tag)).not.toContain("Pending");
    expect(readsOf(file)).toBe(0);
    changed();
    await expect.poll(() => synced(harness.events)).toEqual(["AutoSave_3.sav", file]);
    expect(readsOf(file)).toBe(1);
  });

  test("forget drops an in-flight failure recheck and a new link starts without its label", async () => {
    const control = gate();
    const file = "AutoSave_1.sav";
    await storeFailure(await writeFile(dir, file, save()));
    const harness = await start({ decoder: gatedDecoder() });
    await linked(harness);
    await control.firstStart;
    expect(listingOf(harness, file).read._tag).toBe("Corrupt");
    await harness.run(harness.folder.forget);
    expect(await get(SAVE_LABELS_KEY)).toBeUndefined();
    expect(harness.listing()).toEqual([]);
    await linked(harness);
    await expect.poll(() => harness.listing()[0]?.read._tag).toBe("Pending");
    control.openAll();
    await expectFirstSync(harness, file);
    expect(control.started).toHaveLength(2);
    expect(listingOf(harness, file).read._tag).toBe("Read");
  });

  test("a change during a decode drops the stale result", async () => {
    const control = gate();
    const older = save();
    const newer = save({ padding: 100 });
    await writeFile(dir, "AutoSave_1.sav", older);
    const harness = await start({ decoder: gatedDecoder() });
    await linked(harness);
    await control.firstStart;
    expect(control.started).toEqual([older.length]);
    await writeFile(dir, "AutoSave_2.sav", newer);
    const debounce = holdTimers(DEBOUNCE_MS);
    changed();
    // The debounced refresh replaces the sync, whose decode is then dropped.
    await expect.poll(debounce.pending).toBe(1);
    debounce.run();
    control.openAll();
    await expectFirstSync(harness, "AutoSave_2.sav");
    expect(control.started.slice(0, 2)).toEqual([older.length, newer.length]);
    // The label read of the older save comes after the sync and ends the refresh.
    await settled(harness);
    expect(synced(harness.events)).toEqual(["AutoSave_2.sav"]);
  });

  test.each([
    { hide: false, stale: false },
    { hide: true, stale: false },
    { hide: true, stale: true },
  ])(
    "a label read resumes after a change, hidden during debounce $hide, stored failure $stale",
    async ({ hide, stale }) => {
      const control = gate();
      const older = save();
      const newer = save({ padding: 100 });
      const file = await writeFile(dir, "AutoSave_1.sav", older);
      if (stale) await storeFailure(file);
      await writeFile(dir, "AutoSave_2.sav", newer);
      const harness = await start({ decoder: gatedDecoder() });
      const waits = visibilityWaits();
      await linked(harness);
      await expect.poll(() => control.started).toEqual([newer.length]);
      control.open();
      // The label read of the older save starts and is held.
      await expect.poll(() => control.started).toEqual([newer.length, older.length]);
      // The game writes the .json beside the .sav: the observer fires and the refresh restarts.
      await writeFile(dir, "AutoSave_2.json", new TextEncoder().encode("{}"));
      const debounce = holdTimers(DEBOUNCE_MS);
      changed();
      if (hide) setVisibility("hidden");
      // The debounced refresh replaces the one holding the label read.
      await expect.poll(debounce.pending).toBe(1);
      const before = waits();
      debounce.run();
      if (hide) {
        // After the debounce the hidden refresh waits for the page to show again.
        await expect.poll(waits).toBe(before + 1);
        expect(control.started).toEqual([newer.length, older.length]);
        setVisibility("visible");
      }
      control.openAll();
      await expect.poll(() => listingOf(harness, "AutoSave_1.sav").read._tag).toBe("Read");
      expect(control.started).toEqual([newer.length, older.length, older.length]);
      if (stale) {
        const tags = rowsOf(harness, "AutoSave_1.sav").map(({ read }) => read._tag);
        expect(tags).not.toContain("Pending");
      }
    },
  );

  test("a choose goes ahead of the label reads queued behind it", async () => {
    const control = gate();
    const sizes: Array<number> = [];
    for (const at of [1, 2, 3, 4]) {
      const bytes = save({ padding: at * 100 });
      sizes.push(bytes.length);
      await writeFile(dir, `AutoSave_${at}.sav`, bytes);
    }
    const harness = await start({ decoder: gatedDecoder() });
    await linked(harness);
    // The sync reads the newest save.
    await control.firstStart;
    expect(control.started).toEqual([sizes[3]]);
    control.open();
    await expectFirstSync(harness, "AutoSave_4.sav");
    // The label reads start with the next newest and hold it.
    await expect.poll(() => control.started).toEqual([sizes[3], sizes[2]]);
    // A choose raises its priority as it starts, before `run` returns.
    const chosen = harness.run(harness.folder.choose(listingOf(harness, "AutoSave_1.sav")));
    control.openAll();
    await chosen;
    expect(control.started.slice(0, 3)).toEqual([sizes[3], sizes[2], sizes[0]]);
    expect((await storedSource())?.label.file).toBe("AutoSave_1.sav");
    await settled(harness);
  });
});
