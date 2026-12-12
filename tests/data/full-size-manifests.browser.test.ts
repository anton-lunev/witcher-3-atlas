/// <reference types="@vitest/browser-playwright" />
// Opening Search and Items on full-game-sized manifests (tests/data/synthetic-manifests.ts): the
// decode stays on the main thread, plain, and its longest block stays inside a budget
// (docs/perf-survey-2026-12-11.md, Findings Not Implemented, step 2).
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { AtlasEntry } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, prepare } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { field, openApp, restoreUrl } from "../open-app.ts";
import { buildSyntheticDataset } from "./synthetic-manifests.ts";

// Wall-clock budgets are sensitive to noisy shared CI VMs; the functional tests still run there.
const IS_CI = Boolean(import.meta.env.VITE_CI);
// Measured 2026-12-11 in headless Chromium: the longest block opening Items cold was 80 to 120 ms
// (one run in six 164 ms), Search 30 to 45 ms.
const BLOCK_BUDGET_MS = 300;

// The longest gap between two turns of a message loop is the longest block of the main thread;
// a long-task observer would only report blocks over 50 ms.
async function longestBlock(run: () => Promise<void>): Promise<number> {
  let longest = 0;
  let last = performance.now();
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    channel.port2.postMessage(0);
  };
  channel.port2.postMessage(0);
  try {
    await run();
    return Math.max(longest, performance.now() - last);
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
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

  return {
    ...CATALOG_FILES,
    "/atlas.json": {
      ...atlas,
      itemCatalog: itemCatalogPath,
      locales: [{ ...atlas.locales[0]!, itemStrings: itemStringsPath }],
    },
    [stringsUrl]: { locale: "en", strings: { ...synthStrings, ...baseStrings } },
    [searchUrl]: JSON.parse(dataset.searchJson),
    [lootUrl]: JSON.parse(dataset.lootJson),
    [`/${itemCatalogPath}`]: JSON.parse(dataset.itemCatalogJson),
    [`/${itemStringsPath}`]: JSON.parse(dataset.itemStringsJson),
  };
}

describe("full-game-sized manifests", () => {
  const files = fullScaleFiles();

  beforeEach(async () => {
    await prepare();
    vi.restoreAllMocks();
    serve(files);
    await openApp("/fixture-land");
    await expect.element(page.getByRole("tab", { name: en.items.browse.tab })).toBeVisible();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreUrl();
  });

  const openSearch = async () => {
    const box = field();
    await userEvent.click(box);
    await userEvent.fill(box, "Synthetic steelsword");
    const item = page
      .getByRole("group", { name: en.search.groups.items })
      .getByRole("option", { name: /^Synthetic steelsword /u })
      .first();
    await expect.element(item, { timeout: 5000 }).toBeVisible();
  };

  const openItems = async () => {
    await page.getByRole("tab", { name: en.items.browse.tab }).click();
    await expect.element(page.getByText("4,900 items"), { timeout: 5000 }).toBeVisible();
  };

  test.each([
    ["Search finds an item", openSearch],
    ["Items lists the full catalogue", openItems],
  ])("%s without blocking the main thread", async (_, open) => {
    if (IS_CI) await open();
    else expect(await longestBlock(open)).toBeLessThan(BLOCK_BUDGET_MS);
  });
});
