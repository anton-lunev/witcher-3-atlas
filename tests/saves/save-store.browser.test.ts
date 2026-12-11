import { clear, get } from "idb-keyval";
import { Effect, Schema } from "effect";
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import { beforeEach, expect, test } from "vitest";
import { PlaythroughId } from "../../src/data/schema.ts";
import { PROGRESS_FILE_SOURCE, type SaveSource } from "../../src/saves/progress.ts";
import {
  addImportedSave,
  forgetSaveProgressAtom,
  IMPORTED_LIMIT,
  importedSavesAtom,
  SAVE_SOURCE_KEY,
  saveChoiceAtom,
  saveSourceAtom,
  writeSaveSourceAtom,
} from "../../src/saves/save-store.ts";
import { found, PROGRESS_KEY } from "../../src/state/progress-model.ts";
import { progressAtom, progressStorageAtom } from "../../src/state/progress-storage.ts";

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
  // Writing the save source leaves the manual marks byte for byte as they were.
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(MANUAL);
});

test("a write in one tab refreshes another", async () => {
  const one = AtomRegistry.make();
  const other = AtomRegistry.make();
  await settled(other, saveSourceAtom);
  await call(one, writeSaveSourceAtom, source("QuickSave_1.sav"));
  const seen = await settled(other, saveSourceAtom, (value) => value !== undefined);
  expect(seen?.label.file).toBe("QuickSave_1.sav");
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

test("Forget save progress clears the save source and the imported saves, and keeps manual marks", async () => {
  localStorage.setItem(PROGRESS_KEY, MANUAL);
  const registry = AtomRegistry.make();
  await call(registry, writeSaveSourceAtom, source("AutoSave_1.sav"));
  await run(addImportedSave(source("ManualSave_1.sav")));
  await settled(registry, saveSourceAtom, (value) => value !== undefined);
  registry.set(saveChoiceAtom, { mode: "manual" });
  await call(registry, forgetSaveProgressAtom, undefined);
  await settled(registry, saveSourceAtom, (value) => value === undefined);
  expect(await settled(registry, importedSavesAtom)).toEqual([]);
  expect(await get(SAVE_SOURCE_KEY)).toBeUndefined();
  expect(registry.get(saveChoiceAtom)).toEqual({ mode: "latest" });
  expect(localStorage.getItem(PROGRESS_KEY)).toBe(MANUAL);
});
