import { clear, get, set } from "idb-keyval";
import { Effect, Schema } from "effect";
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { PlaythroughId, SaveSnapshot } from "../../src/data/schema.ts";
import { PROGRESS_FILE_SOURCE, SaveSource } from "../../src/saves/progress.ts";
import {
  addImportedSave,
  clearProgressFileAtom,
  storeProgressFileSave,
  forgetSaveSources,
  IMPORTED_LIMIT,
  importedSavesAtom,
  SAVE_LABELS_KEY,
  SAVE_SOURCE_KEY,
  saveChoiceAtom,
  saveSourceAtom,
  writeSaveSourceAtom,
} from "../../src/saves/save-store.ts";
import { featureJson } from "../builders.ts";
import { serve, urlOf } from "../browser.ts";
import {
  found,
  PROGRESS_KEY,
  readStoredProgress,
  setFound,
  EMPTY_PROGRESS,
} from "../../src/state/progress-model.ts";
import {
  editProgressAtom,
  progressAtom,
  progressStorageAtom,
} from "../../src/state/progress-storage.ts";

const playthrough = Schema.decodeSync(PlaythroughId);
const source = (file: string, overrides: Partial<SaveSource> = {}): SaveSource => ({
  version: 1,
  atlasBuild: "build-1",
  label: {
    file,
    size: 10,
    modified: 1,
    kind: "auto",
    playthrough: playthrough("0123456789abcdef"),
    saveVersion: 68,
  },
  syncedAt: 1,
  entries: { "quest:Q": "completed", "container:land/W3Container/chest": "completed" },
  unmatched: { quests: 0, objectives: 0, pins: 0, containers: 0 },
  player: { x: 0, y: 0, z: 0, yaw: 0 },
  knownTags: [],
  journalQuests: [],
  ...overrides,
});
const MANUAL = JSON.stringify({
  version: 1,
  entries: { "feature:land/Blacksmith/smith": { manual: { source: "manual", state: "found" } } },
});
const BACKUP_KEY = `${PROGRESS_KEY}.unreadable-backup`;
const unreadable = { manual: { state: "future", extra: [1, "original"] } };
const backups = () => JSON.parse(localStorage.getItem(BACKUP_KEY) ?? "{}");

const settled = async <A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  ready: (value: A) => boolean = () => true,
): Promise<A> => {
  registry.mount(atom);
  let value: A | undefined;
  await expect
    .poll(() => {
      const result = registry.get(atom);
      if (!AsyncResult.isSuccess(result) || result.waiting || !ready(result.value)) return false;
      value = result.value;
      return true;
    })
    .toBe(true);
  return value as A;
};
const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
// A function atom runs only while mounted; this waits for the write to finish.
const call = async <A, E, Arg>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Writable<AsyncResult.AsyncResult<A, E>, Arg>,
  arg: Arg,
): Promise<void> => {
  registry.mount(atom);
  registry.set(atom, arg);
  await expect
    .poll(() => AsyncResult.isSuccess(registry.get(atom)) && !registry.get(atom).waiting)
    .toBe(true);
};

beforeEach(async () => {
  localStorage.clear();
  await clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

test("rapid edits share one write and apply to the latest progress under the lock", async () => {
  const registry = AtomRegistry.make();
  try {
    registry.mount(progressStorageAtom);
    registry.mount(editProgressAtom);
    await expect.poll(() => registry.get(progressStorageAtom).writable).toBe(true);
    await expect.poll(() => registry.get(editProgressAtom)).toBeDefined();
    const edit = registry.get(editProgressAtom)!;
    const other = setFound(EMPTY_PROGRESS, "other-tab", true);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(other));
    const writes = vi.spyOn(Storage.prototype, "setItem");
    const keys = Array.from({ length: 100 }, (_, i) => String(i % 23));
    const requests = keys.map((key, i) => edit({ keys: [key], marked: i % 3 === 0 }));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
    expect((await Promise.all(requests)).every(Boolean)).toBe(true);
    expect(writes.mock.calls.filter(([key]) => key === PROGRESS_KEY)).toHaveLength(1);
    const expected = keys.reduce((p, key, i) => setFound(p, key, i % 3 === 0), other);
    expect(readStoredProgress(localStorage.getItem(PROGRESS_KEY) ?? undefined).progress).toEqual(
      expected,
    );
    await expect.poll(() => registry.get(progressStorageAtom).progress).toEqual(expected);
    const manual = setFound(EMPTY_PROGRESS, "last", true);
    expect(await Promise.all([edit("reset"), edit({ manual, save: {}, replace: false })])).toEqual([
      true,
      true,
    ]);
    expect(readStoredProgress(localStorage.getItem(PROGRESS_KEY) ?? undefined).progress).toEqual(
      setFound(EMPTY_PROGRESS, "last", true),
    );
  } finally {
    registry.dispose();
  }
});

test("a fresh reader can finish a mark even when the writer never gets its lock", async () => {
  const writer = AtomRegistry.make();
  const reader = AtomRegistry.make();
  try {
    writer.mount(editProgressAtom);
    await expect.poll(() => writer.get(editProgressAtom)).toBeDefined();
    const lock = vi
      .spyOn(navigator.locks, "request")
      .mockImplementationOnce(() => new Promise(() => {}));
    const edit = writer.get(editProgressAtom)!;
    void edit({ keys: ["a", "b"], marked: "toggle" });
    void edit({ keys: ["b"], marked: false });
    lock.mockRestore();
    writer.dispose();
    const other = setFound(EMPTY_PROGRESS, "c", true);
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ ...other, entries: { ...other.entries, a: unreadable, b: null } }),
    );
    reader.mount(progressStorageAtom);
    const progress = () => reader.get(progressStorageAtom).progress;
    await expect.poll(progress).toEqual(setFound(other, "a", true));
    expect(backups()).toEqual({
      a: { raw: unreadable, backedUpAt: expect.any(Number) },
      b: { raw: null, backedUpAt: expect.any(Number) },
    });
    expect(
      Object.keys(localStorage).filter((key) => key.startsWith(`${PROGRESS_KEY}.mark.`)),
    ).toEqual([]);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(other));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await expect.poll(progress).toEqual(other);
  } finally {
    reader.dispose();
  }
});

const progressEditor = async () => {
  const registry = AtomRegistry.make();
  onTestFinished(() => registry.dispose());
  registry.mount(editProgressAtom);
  await expect.poll(() => registry.get(editProgressAtom)).toBeDefined();
  return { registry, edit: registry.get(editProgressAtom)! };
};

test("a mark backs up only the unreadable entry it replaces and preserves the first backup", async () => {
  const other = setFound(EMPTY_PROGRESS, "c", true);
  const entries = { ...other.entries, a: unreadable, b: "unknown" };
  localStorage.setItem(PROGRESS_KEY, JSON.stringify({ version: 1, entries }));
  const { registry, edit } = await progressEditor();
  registry.mount(progressStorageAtom);
  const writes = vi.spyOn(Storage.prototype, "setItem");
  const mark = { keys: ["a"], marked: true };
  expect(await edit(mark)).toBe(true);
  expect(writes.mock.calls.map(([key]) => key).slice(-2)).toEqual([BACKUP_KEY, PROGRESS_KEY]);
  expect(backups()).toEqual({ a: { raw: unreadable, backedUpAt: expect.any(Number) } });
  const first = backups();
  await expect.poll(() => registry.get(progressStorageAtom).unreadable).toEqual({ b: "unknown" });
  expect(registry.get(progressStorageAtom).progress).toEqual(setFound(other, "a", true));
  expect(await edit(mark)).toBe(true);
  localStorage.setItem(
    PROGRESS_KEY,
    JSON.stringify({ version: 1, entries: { ...entries, a: 42 } }),
  );
  expect(await edit(mark)).toBe(true);
  expect(backups()).toEqual(first);
  expect(writes.mock.calls.filter(([key]) => key === BACKUP_KEY)).toHaveLength(1);
  expect(await edit("reset")).toBe(true);
  expect(backups()).toEqual({
    ...first,
    b: { raw: "unknown", backedUpAt: expect.any(Number) },
  });
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(JSON.stringify(EMPTY_PROGRESS));
  await expect.poll(() => registry.get(progressStorageAtom).unreadable).toEqual({});
});

test("Replace backs up imported save keys and leaves unrelated unreadable entries alone", async () => {
  const entries = { a: unreadable, b: null, c: "unknown" };
  localStorage.setItem(PROGRESS_KEY, JSON.stringify({ version: 1, entries }));
  const { edit } = await progressEditor();
  const manual = setFound(EMPTY_PROGRESS, "b", true);
  expect(await edit({ manual, save: { a: "completed" }, replace: true })).toBe(true);
  expect(backups()).toEqual({
    a: { raw: unreadable, backedUpAt: expect.any(Number) },
    b: { raw: null, backedUpAt: expect.any(Number) },
  });
  expect(readStoredProgress(localStorage.getItem(PROGRESS_KEY) ?? undefined)).toMatchObject({
    progress: manual,
    unreadable: { c: "unknown" },
  });
});

test("a damaged backup prevents reset from erasing the original entries", async () => {
  const raw = JSON.stringify({ version: 1, entries: { a: unreadable } });
  localStorage.setItem(PROGRESS_KEY, raw);
  localStorage.setItem(BACKUP_KEY, "{");
  const { edit } = await progressEditor();
  expect(await edit("reset")).toBe(false);
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(raw);
  expect(localStorage.getItem(BACKUP_KEY)).toBe("{");
});

test("a pending toggle replayed after a failed progress write keeps the original backup", async () => {
  const raw = JSON.stringify({ version: 1, entries: { a: unreadable } });
  localStorage.setItem(PROGRESS_KEY, raw);
  const { registry, edit } = await progressEditor();
  const write = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value;
  const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === PROGRESS_KEY) throw new DOMException("full", "QuotaExceededError");
    Reflect.apply(write, this, [key, value]);
  });
  expect(await edit({ keys: ["a"], marked: "toggle" })).toBe(false);
  writes.mockRestore();
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(raw);
  const first = localStorage.getItem(BACKUP_KEY);
  expect(backups()).toEqual({ a: { raw: unreadable, backedUpAt: expect.any(Number) } });
  const pending = Object.keys(localStorage).find((key) => key.startsWith(`${PROGRESS_KEY}.mark.`))!;
  const resolved = localStorage.getItem(pending)!;
  registry.mount(progressStorageAtom);
  const marked = setFound(EMPTY_PROGRESS, "a", true);
  await expect.poll(() => registry.get(progressStorageAtom).progress).toEqual(marked);
  localStorage.setItem(pending, resolved);
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await expect.poll(() => localStorage.getItem(pending)).toBeNull();
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(JSON.stringify(marked));
  expect(localStorage.getItem(BACKUP_KEY)).toBe(first);
});

test("the save source survives a reload and shows before any folder access", async () => {
  localStorage.setItem(PROGRESS_KEY, MANUAL);
  const first = AtomRegistry.make();
  await call(first, writeSaveSourceAtom, source("AutoSave_1.sav"));
  await settled(first, saveSourceAtom, (value) => value !== undefined);
  first.dispose();

  const reloaded = AtomRegistry.make();
  const stored = await settled(reloaded, saveSourceAtom, (value) => value !== undefined);
  expect(stored?.label.file).toBe("AutoSave_1.sav");
  reloaded.mount(progressAtom);
  await expect.poll(() => found(reloaded.get(progressAtom), "quest:Q")).toBe(true);
  expect(found(reloaded.get(progressAtom), "feature:land/Blacksmith/smith")).toBe(true);
  reloaded.dispose();
  // Writing the save source leaves the manual marks byte for byte as they were.
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(MANUAL);
});

test("a write in one tab refreshes another", async () => {
  const one = AtomRegistry.make();
  const other = AtomRegistry.make();
  // Mounted across the write: only the BroadcastChannel message can make it read again.
  const unmount = other.mount(saveSourceAtom);
  await expect.poll(() => AsyncResult.isSuccess(other.get(saveSourceAtom))).toBe(true);
  await call(one, writeSaveSourceAtom, source("QuickSave_1.sav"));
  const fileOf = () => {
    const result = other.get(saveSourceAtom);
    return AsyncResult.isSuccess(result) ? result.value?.label.file : undefined;
  };
  await expect.poll(fileOf).toBe("QuickSave_1.sav");
  unmount();
});

test("a playthrough switch writes the new source in place of the old one", async () => {
  const registry = AtomRegistry.make();
  await call(registry, writeSaveSourceAtom, source("AutoSave_1.sav"));
  await settled(registry, saveSourceAtom, (value) => value !== undefined);
  const other = source("AutoSave_2.sav", {
    label: {
      ...source("").label,
      file: "AutoSave_2.sav",
      playthrough: playthrough("fedcba9876543210"),
    },
    entries: { "quest:Other": "active" },
  });
  await call(registry, writeSaveSourceAtom, other);
  const stored = await settled(
    registry,
    saveSourceAtom,
    (value) => value?.label.file === "AutoSave_2.sav",
  );
  expect(stored?.entries).toEqual({ "quest:Other": "active" });
});

test("the 11th import drops the oldest", async () => {
  for (let at = 0; at <= IMPORTED_LIMIT; at += 1) {
    await run(
      addImportedSave(
        source(`ManualSave_${at}.sav`, {
          label: { ...source("").label, file: `ManualSave_${at}.sav`, modified: at },
        }),
      ),
    );
  }
  const imported = await settled(AtomRegistry.make(), importedSavesAtom);
  expect(imported).toHaveLength(IMPORTED_LIMIT);
  expect(imported[0]?.label.file).toBe(`ManualSave_${IMPORTED_LIMIT}.sav`);
  expect(imported.map(({ label }) => label.file)).not.toContain("ManualSave_0.sav");
});

test("save entries stored in atlas.progress move to a progress-file source; manual parts stay", async () => {
  localStorage.setItem(
    PROGRESS_KEY,
    JSON.stringify({
      version: 1,
      entries: {
        "quest:Q": {
          manual: { source: "manual", state: "found" },
          save: { source: "save", state: "completed" },
        },
        "feature:land/BanditCamp/camp": { save: { source: "save", state: "disabled" } },
      },
    }),
  );
  const registry = AtomRegistry.make();
  registry.mount(progressStorageAtom);
  await expect.poll(() => registry.get(progressStorageAtom).status).toBe("ready");
  expect(JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "")).toEqual({
    version: 1,
    entries: { "quest:Q": { manual: { source: "manual", state: "found" } } },
  });
  const moved = await settled(registry, saveSourceAtom, (value) => value !== undefined);
  expect(moved?.label.file).toBe(PROGRESS_FILE_SOURCE);
  expect(moved?.entries).toEqual({
    "quest:Q": "completed",
    "feature:land/BanditCamp/camp": "completed",
  });
  expect(await settled(registry, importedSavesAtom)).toHaveLength(1);
  expect(registry.get(saveChoiceAtom)).toMatchObject({ mode: "pinned", imported: true });
});

test("Forgetting the save sources clears the source, the imported saves and the labels, and keeps manual marks", async () => {
  localStorage.setItem(PROGRESS_KEY, MANUAL);
  const registry = AtomRegistry.make();
  await call(registry, writeSaveSourceAtom, source("AutoSave_1.sav"));
  await run(addImportedSave(source("ManualSave_1.sav")));
  await set(SAVE_LABELS_KEY, {});
  await settled(registry, saveSourceAtom, (value) => value !== undefined);
  await run(forgetSaveSources);
  await settled(registry, saveSourceAtom, (value) => value === undefined);
  expect(await settled(registry, importedSavesAtom)).toEqual([]);
  expect(await get(SAVE_SOURCE_KEY)).toBeUndefined();
  expect(await get(SAVE_LABELS_KEY)).toBeUndefined();
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(MANUAL);
});

test("Replace with no save entries clears the progress-file source it was showing", async () => {
  await run(
    storeProgressFileSave({
      save: { "quest:Q": "completed" },
      label: undefined,
      replace: false,
      atlasBuild: "build-1",
      now: 1,
      activate: "always",
    }),
  );
  await run(addImportedSave(source("ManualSave_1.sav")));
  const registry = AtomRegistry.make();
  registry.set(saveChoiceAtom, {
    mode: "pinned",
    file: PROGRESS_FILE_SOURCE,
    modified: 1,
    size: 0,
  });
  await call(registry, clearProgressFileAtom, undefined);
  expect(await get(SAVE_SOURCE_KEY)).toBeUndefined();
  const imported = await settled(registry, importedSavesAtom);
  expect(imported.map(({ label }) => label.file)).toEqual(["ManualSave_1.sav"]);
  expect(registry.get(saveChoiceAtom)).toEqual({ mode: "latest" });
});

// A served atlas whose build differs from the stored source's: one region, one signpost.
const MANIFEST_PATH = "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const FEATURES_URL = "/data/regions/fixture-land/features.dddddddddddddddd.json";
const ATLAS = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: MANIFEST_PATH,
        nameStringIds: [],
        worlds: ["levels/fixture/fixture.w2w"],
      },
    ],
    locales: [],
    coverage: "data/coverage.cccccccccccccccc.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  [`/${MANIFEST_PATH}`]: {
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
    layers: [],
    controlPoints: [],
    files: { features: "features.dddddddddddddddd.json" },
  },
  [FEATURES_URL]: { region: "fixture-land", features: [featureJson("crossing", "RoadSign")] },
};
const BUILD_B = "0.0.0.1/manifest.aaaaaaaaaaaaaaaa.json";
const SIGNPOST = "feature:fixture-land/RoadSign/crossing";
const joined = (file: string, syncedAt: number, discovered: ReadonlyArray<string>) =>
  source(file, {
    atlasBuild: "build-A",
    syncedAt,
    label: { ...source("").label, file, modified: syncedAt },
    entries: {},
    snapshot: Schema.decodeSync(SaveSnapshot)({
      saveVersion: 68,
      playthrough: "0123456789abcdef",
      world: "levels/fixture/fixture.w2w",
      player: { x: 0, y: 0, z: 0, yaw: 0 },
      known: [],
      discovered: [...discovered],
      disabled: [],
      journal: [],
      opened: [],
      gwent: [],
    }),
  });
const storedSource = async () => {
  const value = await get(SAVE_SOURCE_KEY);
  return value === undefined ? undefined : Schema.decodeUnknownSync(SaveSource)(value);
};

test("a source joined under another build is joined again from its snapshot and written back", async () => {
  serve(ATLAS);
  const registry = AtomRegistry.make();
  await call(registry, writeSaveSourceAtom, joined("AutoSave_1.sav", 1, ["crossing"]));
  registry.mount(progressAtom);
  await expect.poll(async () => (await storedSource())?.atlasBuild).toBe(BUILD_B);
  expect((await storedSource())?.entries).toEqual({ [SIGNPOST]: "discovered" });
  await expect.poll(() => found(registry.get(progressAtom), SIGNPOST)).toBe(true);
  registry.dispose();
});

test("a progress file keeps its entries but refreshes untracked keys after a build change", async () => {
  serve(ATLAS);
  const registry = AtomRegistry.make();
  onTestFinished(() => registry.dispose());
  const prior = source(PROGRESS_FILE_SOURCE, { untracked: ["container:old"] });
  await call(registry, writeSaveSourceAtom, prior);
  registry.mount(progressAtom);
  await expect.poll(async () => (await storedSource())?.untracked).toEqual([]);
  expect((await storedSource())?.entries).toEqual(prior.entries);
  expect((await storedSource())?.atlasBuild).toEqual(BUILD_B);
});

test("a re-join never overwrites a newer source written meanwhile", async () => {
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const answer = serve(ATLAS).getMockImplementation()!;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (urlOf(input) === FEATURES_URL) await gate;
    return answer(input, init);
  });
  const registry = AtomRegistry.make();
  await call(registry, writeSaveSourceAtom, joined("AutoSave_1.sav", 1, ["crossing"]));
  registry.mount(progressAtom);
  await expect
    .poll(() => vi.mocked(fetch).mock.calls.some(([input]) => urlOf(input) === FEATURES_URL))
    .toBe(true);
  // Another tab writes a newer save while the re-join waits for the region files; its message
  // has not arrived, so only the re-join's own check keeps the newer save.
  await set(SAVE_SOURCE_KEY, Schema.encodeSync(SaveSource)(joined("AutoSave_2.sav", 2, [])));
  release();
  await expect.poll(async () => (await storedSource())?.atlasBuild).toBe(BUILD_B);
  const stored = await storedSource();
  expect(stored?.label.file).toBe("AutoSave_2.sav");
  expect(stored?.syncedAt).toBe(2);
  expect(stored?.entries).toEqual({});
});
