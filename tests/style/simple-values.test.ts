import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const CHECKED_FILES = [
  "src/components/ui/button.tsx",
  "src/components/ui/checkbox.tsx",
  "src/components/ui/dialog.tsx",
  "src/components/ui/input.tsx",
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
  "src/ui/GameDialog.tsx",
  "src/ui/MapFilters.tsx",
];

const ALLOWLIST: ReadonlyArray<{ file: string; value: string; reason: string }> = [];

test.each(CHECKED_FILES)("%s uses whole pixels, tokens and the Tailwind scale", (file) => {
  const source = readFileSync(file, "utf8");
  const fractional = source.match(/\b\d*\.\d+px\b/g) ?? [];
  const arbitrary = file.endsWith(".css")
    ? (source.replace(/(?:@theme(?:\s+\w+)?|:root)\s*\{[^{}]*\}/g, "").match(/-?\b\d+px\b/g) ?? [])
    : (source.match(/\[[^\]\s"'`]*\dpx[^\]\s"'`]*\]/g) ?? []);
  expect(fractional).toEqual([]);
  expect(
    arbitrary.filter(
      (value) => !ALLOWLIST.some((entry) => entry.file === file && entry.value === value),
    ),
  ).toEqual([]);
});
