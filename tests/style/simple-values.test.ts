import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const CHECKED_FILES = [
  "src/interiors/FloorPreview.tsx",
  "src/interiors/FootprintLayer.tsx",
  "src/interiors/InteriorDialog.tsx",
  "src/interiors/footprints.ts",
  "src/interiors/model.ts",
  "src/map/LayerSwitch.tsx",
  "src/routes/Region.tsx",
  "src/shortcuts/MapShortcuts.tsx",
  "src/shortcuts/ShortcutHelp.tsx",
  "src/shortcuts/ShortcutsProvider.tsx",
  "src/shortcuts/registry.ts",
  "src/shortcuts/useShortcutAria.ts",
  "src/ui/classes.ts",
  "src/ui/FeatureCard.tsx",
  "src/ui/GameCheckbox.tsx",
  "src/ui/GameDialog.tsx",
  "src/ui/MapFilters.tsx",
];

const ALLOWLIST: ReadonlyArray<{ file: string; value: string; reason: string }> = [
  {
    file: "src/interiors/FloorPreview.tsx",
    value: "[min(var(--container-w3-floor-preview),var(--spacing-w3-viewport-inner))]",
    reason: "Limit the preview to its nominal width or the viewport gutters, whichever fits.",
  },
  {
    file: "src/interiors/FloorPreview.tsx",
    value: "[--preview-bottom-gutter:var(--spacing-w3-edge-gutter)]",
    reason: "Use the page gutter when shifting the preview inward on phones.",
  },
  {
    file: "src/interiors/FloorPreview.tsx",
    value: "[--preview-bottom-gutter:var(--spacing-w3-map-bar)]",
    reason: "Keep the preview above the desktop map bar.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[calc(100%-var(--spacing-w3-left-clearance)-var(--spacing-w3-journal-right))]",
    reason: "Fit the journal between the legend's focus clearance and the right inset.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[--search-results-max-height:var(--spacing-w3-search-results)]",
    reason: "Keep three 35 px rows and end just above the legend arrow when the stage has room.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[1fr_auto]",
    reason: "Let the tracker share its title row with the journal toggle.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[var(--spacing-w3-tracker-title)_minmax(0,1fr)]",
    reason: "Reserve the title row and give the scrolling tracker objectives the remaining height.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[1914px]",
    reason: "Below this stage width the card and journal need vertical clearance.",
  },
  {
    file: "src/routes/Region.tsx",
    value:
      "[max(var(--spacing-w3-journal-bottom),calc(var(--spacing-w3-card-bottom)+var(--w3-quest-card-height)+var(--spacing-w3-edge-gutter)))]",
    reason: "Keep the journal above the card as its measured height changes with reflow.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))]",
    reason: "Narrow the card when the legend pushes it close to the viewport's right edge.",
  },
  {
    file: "src/routes/Region.tsx",
    value:
      "[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]",
    reason: "Anchor the card near the stage centre while clearing the legend's focus outline.",
  },
  {
    file: "src/shortcuts/ShortcutHelp.tsx",
    value: "[minmax(0,1fr)_auto]",
    reason: "Allow shortcut descriptions to wrap beside keycaps of varying widths.",
  },
];

test.each(CHECKED_FILES)("%s uses whole pixels, tokens and the Tailwind scale", (file) => {
  const source = readFileSync(file, "utf8");
  const fractional = source.match(/\d*\.\d+(?:px\b|%)/g) ?? [];
  const offGrid = [...source.matchAll(/(\d*\.?\d+)(?:rem|em)\b/g)]
    .filter(([, value]) => !Number.isInteger(Number(value) * 4))
    .map(([literal]) => literal);
  const arbitrary = file.endsWith(".css")
    ? (source.replace(/(?:@theme(?:\s+\w+)?|:root)\s*\{[^{}]*\}/g, "").match(/-?\b\d+px\b/g) ?? [])
    : (source.match(/\[[^\]\s"'`]*\]/g) ?? []).filter((value) =>
        /\d(?:px\b|r?em\b|d?v[hw]\b|fr\b|%)|--(?:spacing|container)-w3-/.test(value),
      );
  expect(fractional).toEqual([]);
  expect(offGrid).toEqual([]);
  expect(
    arbitrary.filter(
      (value) => !ALLOWLIST.some((entry) => entry.file === file && entry.value === value),
    ),
  ).toEqual([]);
});
