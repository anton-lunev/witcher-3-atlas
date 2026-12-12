import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

interface AllowEntry {
  readonly file: string;
  readonly value: string;
  readonly reason: string;
}

const CHECKED_FILES: readonly string[] = [
  "src/index.css",
  "src/map/atlas-map.css",
  "src/quests/model.ts",
  "src/quests/objective-layer.ts",
  "src/quests/ObjectiveLayer.tsx",
  "src/quests/QuestPanel.tsx",
  "src/quests/QuestTracker.tsx",
  "src/quests/QuestTypeFilter.tsx",
  "src/interiors/IndoorMaps.tsx",
  "src/interiors/go-inside.ts",
  "src/interiors/level-words.ts",
  "src/interiors/InteriorsToggle.tsx",
  "src/interiors/indoor-state.ts",
  "src/interiors/model.ts",
  "src/interiors/overlay.ts",
  "src/interiors/plans.ts",
  "src/interiors/useIndoorFloor.ts",
  "src/routes/Region.tsx",
  "src/shortcuts/MapShortcuts.tsx",
  "src/shortcuts/ShortcutHelp.tsx",
  "src/shortcuts/ShortcutsProvider.tsx",
  "src/shortcuts/registry.ts",
  "src/shortcuts/useShortcutAria.ts",
  "src/ui/classes.ts",
  "src/ui/FeatureCard.tsx",
  "src/ui/CheckControl.tsx",
  "src/ui/GameCheckbox.tsx",
  "src/ui/GameDialog.tsx",
  "src/ui/FilterRow.tsx",
  "src/ui/gameUi.tsx",
  "src/ui/MapFilters.tsx",
  "src/ui/GroupPinsSetting.tsx",
  "src/map/ClusterCard.tsx",
  "src/map/PinTooltip.tsx",
  "src/map/MapInteractions.tsx",
  "src/routes/Design.tsx",
  "src/ui/SearchBox.tsx",
  "src/search/index.ts",
  "src/search/normalize.ts",
  "src/ui/MapTab.tsx",
  "src/routes/Home.tsx",
  "src/routes/Root.tsx",
  "src/routes/About.tsx",
  "src/ui/RegionName.tsx",
  "src/ui/MessagePanel.tsx",
  "src/ui/WorldView.tsx",
  "src/ui/WorldViewLink.tsx",
  "src/ui/world-view.css",
];

const ALLOWLIST: readonly AllowEntry[] = [
  {
    file: "src/routes/Region.tsx",
    value: "[calc(100%-var(--spacing-w3-left-clearance)-var(--spacing-w3-journal-right))]",
    reason: "Fit the journal between the legend's focus clearance and the right inset.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[--search-results-max-height:var(--spacing-w3-search-results)]",
    reason: "Keep the search popup's own height budget when it opens over the legend.",
  },
  {
    file: "src/routes/Region.tsx",
    value: "[calc(100%-var(--card-left)-var(--spacing-w3-corner-clearance))]",
    reason: "Narrow the card so it always clears the right corner column.",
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
  {
    file: "src/index.css",
    value: "calc(1px * sqrt(0.5))",
    reason:
      "The map label's shadow offset, 1 px at 45 degrees as the canvas draws it; a token, so the scan exempts it, listed because it is a fraction of a pixel.",
  },
  {
    file: "src/index.css",
    value: "calc(2px * sqrt(0.75))",
    reason:
      "The map label's shadow blur, 2σ of the game's three 2 px box blurs (docs/ui.md section 4.5); a token, listed for the same reason.",
  },
];

const ROOT = path.resolve(import.meta.dirname, "../..");
const FRACTIONAL_PX = /(?:\d+\.\d+|\.\d+)px\b/g;
const WHOLE_PX = /(?<![.\d])-?\d+px\b/g;
const REM_EM_LITERAL = /(?<![A-Za-z0-9_.])(-?(?:\d+(?:\.\d+)?|\.\d+))(?:rem|em)\b/g;
const DECIMAL_PERCENT = /(?<![A-Za-z0-9_.])-?(?:\d+\.\d+|\.\d+)%/g;
const TAILWIND_ARBITRARY_TOKEN =
  /(?<=^|[\s"'`}])(?:(?:[^\s"'`{}[\]:]+(?:\[[^\]\s"'`{}]*\])?|\[[^\]\s"'`{}]*\]):)*-?(?:[A-Za-z0-9_-]+-)?\[(?:[^\]"'`\s{}]|\$\{[^}]*\})+\](?:\/(?:\[[^\]]+\]|[A-Za-z0-9_.]+))?!?/g;
const CALC_START = /\bcalc\(/g;
const STYLE_OBJECT_START = /\bstyle\s*=\s*\{\s*\{/g;
const TOKEN_BLOCK_HEADER = /^(?:@theme(?:\s+inline)?|:root)$/;

function isQuarterStep(rawNumber: string): boolean {
  const dot = rawNumber.indexOf(".");
  if (dot === -1) return true;
  const frac = rawNumber.slice(dot + 1).replace(/0+$/, "");
  return frac === "" || frac === "25" || frac === "5" || frac === "75";
}

const rules = [
  { pattern: WHOLE_PX, description: "px" },
  { pattern: REM_EM_LITERAL, description: "imprecise rem/em" },
  { pattern: DECIMAL_PERCENT, description: "decimal percent" },
];

function* restrictedValues(text: string) {
  for (const { pattern, description } of rules) {
    for (const match of text.matchAll(pattern)) {
      if (pattern === REM_EM_LITERAL && isQuarterStep(match[1]!)) continue;
      yield { value: match[0], index: match.index, description };
    }
  }
}

function stripComments(source: string, isCss: boolean): string {
  const withoutBlocks = source.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, " "),
  );
  if (isCss) return withoutBlocks;
  return withoutBlocks.replace(
    /(^|[\s;{}(),])\/\/[^\n]*/gm,
    (match, prefix: string) => prefix + " ".repeat(match.length - prefix.length),
  );
}

type Report = (index: number, value: string, rule: string) => void;

function scanCss(source: string, report: Report) {
  const tokenBlocks: boolean[] = [];
  let start = 0;
  for (const boundary of source.matchAll(/[{};]|$/g)) {
    const delimiter = boundary[0];
    const segment = source.slice(start, boundary.index);
    const token = tokenBlocks.at(-1) && /^\s*--[\w-]+\s*:/.test(segment);
    if (delimiter === "{" || !token) {
      for (const { value, index, description } of restrictedValues(segment)) {
        report(start + index, value, `CSS ${description} literal`);
      }
    }
    if (delimiter === "{") tokenBlocks.push(TOKEN_BLOCK_HEADER.test(segment.trim()));
    if (delimiter === "}") tokenBlocks.pop();
    start = boundary.index + 1;
  }
}

function readQuotedLiteral(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "\\") {
      i += 1;
    } else if (ch === quote) {
      return i + 1;
    }
  }
  return source.length;
}

function readTemplateLiteral(source: string, start: number): number {
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "\\") {
      i += 1;
    } else if (ch === "`") {
      return i + 1;
    } else if (ch === "$" && source[i + 1] === "{") {
      i += 2;
      let depth = 1;
      while (i < source.length && depth > 0) {
        const inner = source[i];
        if (inner === '"' || inner === "'") {
          i = readQuotedLiteral(source, i);
          continue;
        }
        if (inner === "`") {
          i = readTemplateLiteral(source, i);
          continue;
        }
        if (inner === "{") depth += 1;
        else if (inner === "}") depth -= 1;
        i += 1;
      }
      i -= 1;
    }
  }
  return source.length;
}

function scanScript(source: string, report: Report) {
  const covered: Array<readonly [number, number]> = [];

  const check = (start: number, value: string, kind: "arbitrary" | "style" | "calc") => {
    // A calc inside a utility or a style value is one exception, at the enclosing value.
    if (kind !== "calc") covered.push([start, start + value.length]);
    const rule =
      kind !== "calc" && /\}px\b/.test(value)
        ? "px"
        : restrictedValues(value).next().value?.description;
    if (rule) report(start, value, `${kind} ${rule} value`);
  };

  for (const match of source.matchAll(TAILWIND_ARBITRARY_TOKEN)) {
    check(match.index, match[0], "arbitrary");
  }

  for (const match of source.matchAll(STYLE_OBJECT_START)) {
    let depth = 1;
    let i = match.index + match[0].length;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const end = ch === "`" ? readTemplateLiteral(source, i) : readQuotedLiteral(source, i);
        check(i + 1, source.slice(i + 1, end - 1), "style");
        i = end;
        continue;
      }
      if (ch === "{") depth++;
      if (ch === "}") depth--;
      i++;
    }
  }

  for (const { index } of source.matchAll(CALC_START)) {
    if (covered.some(([start, end]) => index >= start && index < end)) continue;
    let depth = 0;
    for (let i = index; i < source.length; i++) {
      if (source[i] === "(") depth++;
      if (source[i] === ")") {
        depth--;
        if (depth === 0) {
          check(index, source.slice(index, i + 1), "calc");
          break;
        }
      }
    }
  }
}

function scanFile(file: string, source: string, allowlist = ALLOWLIST) {
  const css = file.endsWith(".css");
  const cleaned = stripComments(source, css);
  const violations: string[] = [];
  const report: Report = (index, value, rule) => {
    const line = cleaned.slice(0, index).split("\n").length;
    violations.push(`${file}:${line}: ${rule} "${value}"`);
  };

  // Fractional pixels are forbidden even in tokens and allowlisted values (docs/ui.md §2).
  for (const match of cleaned.matchAll(FRACTIONAL_PX)) {
    report(match.index, match[0], "fractional px value");
  }

  const allowed = new Set(
    allowlist.filter((entry) => entry.file === file).map((entry) => entry.value),
  );
  const scan = css ? scanCss : scanScript;
  scan(cleaned, (index, value, rule) => {
    if (!allowed.has(value)) report(index, value, `unlisted ${rule}`);
  });
  return violations;
}

describe("simple CSS values", () => {
  test("every allowlist entry names a checked file that holds its value, and carries a reason", () => {
    for (const entry of ALLOWLIST) {
      expect(CHECKED_FILES).toContain(entry.file);
      expect(fs.readFileSync(path.join(ROOT, entry.file), "utf8")).toContain(entry.value);
      expect(entry.value.trim().length).toBeGreaterThan(0);
      expect(entry.reason.trim().length).toBeGreaterThan(0);
    }
  });

  test.each(CHECKED_FILES)("%s uses whole pixels in tokens and simple values elsewhere", (file) => {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    expect(scanFile(file, source)).toEqual([]);
  });

  test("CSS tokens may use precise values but fractional pixels are always forbidden", () => {
    const css = `
      :root { --gap: 4px; --bad: 1.5px; }
      @theme inline { --text: 0.3rem; --stop: 33.333%; }
      @media (min-width: 64.1rem) { [style*="10px"] { gap: 4px; left: 33.333%; } }
      .valid { width: 1.75rem; padding: 0.25em; height: 100%; }
    `;
    expect(scanFile("a.css", css)).toEqual([
      'a.css:2: fractional px value "1.5px"',
      'a.css:4: unlisted CSS imprecise rem/em literal "64.1rem"',
      'a.css:4: unlisted CSS px literal "10px"',
      'a.css:4: unlisted CSS px literal "4px"',
      'a.css:4: unlisted CSS decimal percent literal "33.333%"',
    ]);
  });

  test("Tailwind, inline styles and calc require exceptions for nonstandard values", () => {
    const source = [
      'const cls = "hover:data-[x=1]:w-[10px] top-[-10px] gap-[0.3rem] tracking-[0.03em] w-[33.333%]";',
      "const dyn = `top-[${n}px]`;",
      'const width = "calc(50% - var(--gap) - 10px)";',
      '<div style={{ width: "10px", left: `${x}px`, top: `calc(${y}% - 0.3rem)`, height: "33.333%" }} />',
      '<div className="w-[1.75rem] h-[50%] max-w-[calc(100%-1.5rem)]" style={{ top: `${p}%` }} />',
      '<div className="max-w-[calc(100%-20px)]" />',
    ].join("\n");
    const values = [
      "hover:data-[x=1]:w-[10px]",
      "top-[-10px]",
      "gap-[0.3rem]",
      "tracking-[0.03em]",
      "w-[33.333%]",
      "top-[${n}px]",
      "max-w-[calc(100%-20px)]",
      "10px",
      "${x}px",
      "calc(${y}% - 0.3rem)",
      "33.333%",
      "calc(50% - var(--gap) - 10px)",
    ];
    const violations = scanFile("a.tsx", source);
    expect(violations).toHaveLength(values.length);
    for (const value of values)
      expect(violations).toContainEqual(expect.stringContaining(`"${value}"`));
    const allowed = values.map((value) => ({ file: "a.tsx", value, reason: "test" }));
    expect(scanFile("a.tsx", source, allowed)).toEqual([]);
  });
});
