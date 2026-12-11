/// <reference types="@vitest/browser-playwright" />
// Verifies cooperative decode scheduling and that opening Search and Items with synthetic
// full-game-sized manifests produces no >50 ms main-thread long task.
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  AtlasEntry,
  ContainersFile,
  LootFile,
  SearchFile,
  StringsFile,
} from "../../src/data/schema.ts";
import { decodeJsonScheduled } from "../../src/data/schedule.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, prepare } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
import { buildSyntheticDataset } from "./synthetic-manifests.ts";

// Wall-clock >50 ms long-task assertions are sensitive to noisy shared CI VMs; functional decode
// coverage still runs in CI.
const IS_CI = Boolean(import.meta.env.VITE_CI);

async function observeLongTasks<A>(run: () => Promise<A>): Promise<{
  readonly result: A;
  readonly longTasks: ReadonlyArray<number>;
}> {
  const longTasks: Array<number> = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration));
  });
  observer.observe({ type: "longtask", buffered: false });
  await new Promise((resolve) => setTimeout(resolve, 25));
  const result = await run();
  await new Promise((resolve) => setTimeout(resolve, 50));
  observer.disconnect();
  return { result, longTasks };
}

function fullScaleFiles() {
  const dataset = buildSyntheticDataset();
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES["/atlas.json"]);
  const stringsUrl = `/${atlas.locales[0]!.strings}`;
  const searchUrl = `/${atlas.search!}`;
  const lootUrl = `/${atlas.loot!}`;
  const itemCatalogPath = "data/items/catalog.1111111111111111.json";
  const itemStringsPath = "data/strings/items-en.2222222222222222.json";

  const baseStrings = (CATALOG_FILES[stringsUrl] as { strings: Record<string, string> }).strings;
  const synthStrings = (JSON.parse(dataset.stringsJson) as { strings: Record<string, string> })
    .strings;

  const fullAtlas = {
    ...(CATALOG_FILES["/atlas.json"] as object),
    itemCatalog: itemCatalogPath,
    locales: [
      {
        ...(CATALOG_FILES["/atlas.json"] as { locales: Array<object> }).locales[0]!,
        itemStrings: itemStringsPath,
      },
    ],
  };

  return {
    dataset,
    files: {
      ...CATALOG_FILES,
      "/atlas.json": fullAtlas,
      [stringsUrl]: { locale: "en", strings: { ...synthStrings, ...baseStrings } },
      [searchUrl]: JSON.parse(dataset.searchJson),
      [lootUrl]: JSON.parse(dataset.lootJson),
      [`/${itemCatalogPath}`]: JSON.parse(dataset.itemCatalogJson),
      [`/${itemStringsPath}`]: JSON.parse(dataset.itemStringsJson),
    } as Readonly<Record<string, unknown>>,
  };
}

describe("scheduled manifest decode", () => {
  const { dataset, files } = fullScaleFiles();

  beforeEach(async () => {
    await prepare();
    vi.restoreAllMocks();
    serve(files);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreUrl();
  });

  test("concurrent full-size manifest decodes succeed and yield without >50 ms long tasks", async () => {
    const { result, longTasks } = await observeLongTasks(async () =>
      Promise.all([
        Effect.runPromise(decodeJsonScheduled(dataset.searchJson, SearchFile, (issue) => issue)),
        Effect.runPromise(decodeJsonScheduled(dataset.lootJson, LootFile, (issue) => issue)),
        Effect.runPromise(
          decodeJsonScheduled(dataset.containersJson, ContainersFile, (issue) => issue),
        ),
        Effect.runPromise(decodeJsonScheduled(dataset.stringsJson, StringsFile, (issue) => issue)),
      ]),
    );
    expect(result[0].items.length).toBe(2000);
    expect(result[1].tables.length).toBe(1963);
    expect(result[2].containers.length).toBe(10104);
    expect(Object.keys(result[3].strings).length).toBe(10000);
    if (!IS_CI) expect(longTasks).toEqual([]);
  });

  test("invalid large JSON surfaces a decode error through decodeJsonScheduled", async () => {
    const bigInvalid = "{".repeat(70000);
    const error = await Effect.runPromise(
      Effect.flip(decodeJsonScheduled(bigInvalid, StringsFile, (issue) => issue)),
    );
    expect(error).toContain("SyntaxError");
  });

  test.skipIf(IS_CI)(
    "opening Search with full-size synthetic data produces no >50 ms long task",
    async () => {
      await openApp("/fixture-land");
      await expect.element(page.getByRole("tab", { name: en.items.browse.tab })).toBeVisible();

      const { longTasks } = await observeLongTasks(async () => {
        const box = page.getByRole("combobox", { name: en.search.label });
        await userEvent.click(box);
        await userEvent.fill(box, "Synthetic steelsword");
        await expect.element(page.getByRole("option").first(), { timeout: 5000 }).toBeVisible();
      });

      expect(longTasks).toEqual([]);
    },
  );

  test.skipIf(IS_CI)(
    "opening Items with full-size synthetic data produces no >50 ms long task",
    async () => {
      await openApp("/fixture-land");
      await expect.element(page.getByRole("tab", { name: en.items.browse.tab })).toBeVisible();

      const { longTasks } = await observeLongTasks(async () => {
        await page.getByRole("tab", { name: en.items.browse.tab }).click();
        await expect.element(page.getByText("4,900 items"), { timeout: 5000 }).toBeVisible();
      });

      expect(longTasks).toEqual([]);
    },
  );
});
