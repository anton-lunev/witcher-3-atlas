import { createAgent } from "@ui-sdk/react/agent";
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { QuestIndex, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { layerOf, manifestOf, recordImages, serve } from "../browser.ts";
import { resetHotkeys } from "../hotkeys.tsx";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";
import { index, strings } from "./data.ts";

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  await page.viewport(1920, 1080);
});

afterEach(async () => {
  await resetHotkeys();
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

test("the agent resolves every quest legend row and journal header from the region page", async () => {
  const manifest = manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")]);
  serve({
    "/atlas.json": {
      schemaVersion: 1,
      gameBuild: "0.0.0.1",
      regions: [
        {
          id: "fixture-land",
          manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
          nameStringIds: ["9000000"],
        },
      ],
      locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
      coverage: "data/coverage.dddddddddddddddd.json",
      legend: "data/legend.eeeeeeeeeeeeeeee.json",
    },
    "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
      ...manifest,
      files: { ...manifest.files, quests: "quests.0123456789abcdef.json" },
    },
    "/data/regions/fixture-land/features.0000000000000000.json": {
      region: "fixture-land",
      features: [],
    },
    "/data/regions/fixture-land/quests.0123456789abcdef.json": Schema.encodeSync(QuestIndex)(index),
    "/data/strings/en.cccccccccccccccc.json": {
      locale: "en",
      strings: {
        ...Schema.encodeSync(StringsFile)(strings).strings,
        "9000000": "Fixture Land",
        "9000599": "The Fixture Path",
        "9000600": "The Fixture Treasure",
      },
    },
  });
  recordImages();
  await openApp("/fixture-land");
  const legend = page.getByRole("toolbar", { name: en.quests.typeFilter });
  await expect.element(legend).toBeInTheDocument();
  legend.element().scrollIntoView({ block: "nearest" });
  for (const name of Object.values(en.quests.journalType)) {
    await expect.element(legend.getByText(name, { exact: true })).toBeVisible();
  }
  const agent = createAgent();
  for (const label of Object.values(en.quests.legendType)) {
    expect(await agent.query({ text: label })).toMatchObject([{ component: "toggle", label }]);
  }

  // The journal is the left panel's next tab (docs/ui.md 9.2).
  await page.getByRole("tab", { name: en.quests.heading }).click();
  const journal = page.getByRole("region", { name: en.quests.heading });
  for (const name of Object.values(en.quests.journalType)) {
    await expect.element(journal.getByRole("button", { name })).toBeVisible();
  }
  expect(document.querySelectorAll(`[aria-label="${en.quests.journalGroups}"]`)).toHaveLength(1);
  expect(await agent.query({ text: en.quests.journalGroups })).toMatchObject([
    { component: "accordion", label: en.quests.journalGroups },
  ]);
  for (const label of Object.values(en.quests.journalType)) {
    const trigger = journal.getByRole("button", { name: label });
    const close = await agent.act({ steps: [{ ref: label, action: "close", args: [label] }] });
    expect(close.ok, close.error?.message).toBe(true);
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
    const open = await agent.act({ steps: [{ ref: label, action: "open", args: [label] }] });
    expect(open.ok, open.error?.message).toBe(true);
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  }
});
