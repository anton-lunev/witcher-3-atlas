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
  "src/interiors/FloorPreview.tsx",
  "src/interiors/FootprintLayer.tsx",
  "src/interiors/IndoorMaps.tsx",
  "src/interiors/InteriorDialog.tsx",
  "src/interiors/InteriorsToggle.tsx",
  "src/interiors/footprints.ts",
  "src/interiors/model.ts",
  "src/interiors/overlay.ts",
  "src/interiors/PlanView.tsx",
  "src/interiors/plans.ts",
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
  "src/ui/FilterRow.tsx",
  "src/ui/gameUi.tsx",
  "src/ui/MapFilters.tsx",
  "src/routes/Design.tsx",
  "src/ui/SearchBox.tsx",
  "src/search/index.ts",
  "src/search/normalize.ts",
  "src/ui/TopBar.tsx",
  "src/routes/Home.tsx",
  "src/routes/Root.tsx",
  "src/routes/About.tsx",
  "src/ui/RegionName.tsx",
  "src/ui/MessagePanel.tsx",
];

const ALLOWLIST: readonly AllowEntry[] = [
  {
    file: "src/interiors/FloorPreview.tsx",
    value:
      "min(0px, calc(100vw - ${left} - var(--spacing-w3-edge-gutter) - 100%)) min(0px, calc(100dvh - var(--preview-bottom-gutter) - ${top} - 100%))",
    reason: "Shift the preview back on screen; a math function mixing lengths needs 0px, not 0.",
  },
  {
    file: "src/routes/Region.tsx",
    value:
      "lg:max-[1914px]:bottom-[max(var(--spacing-w3-journal-bottom),calc(var(--spacing-w3-card-bottom)+var(--w3-quest-card-height)+var(--spacing-w3-edge-gutter)))]",
    reason: "Below this stage width the journal must clear the card vertically.",
  },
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
const HAS_FRACTIONAL_PX = /(?:\d+\.\d+|\.\d+)px\b/;
const WHOLE_PX = /(?<![.\d])-?\d+px\b/g;
const HAS_WHOLE_PX = /(?<![.\d])-?\d+px\b/;
const REM_EM_LITERAL = /(?<![A-Za-z0-9_.])(-?(?:\d+(?:\.\d+)?|\.\d+))(?:rem|em)\b/g;
const DECIMAL_PERCENT = /(?<![A-Za-z0-9_.])-?(?:\d+\.\d+|\.\d+)%/g;
const HAS_DECIMAL_PERCENT = /(?<![A-Za-z0-9_.])-?(?:\d+\.\d+|\.\d+)%/;
const TAILWIND_ARBITRARY_TOKEN =
  /(?<=^|[\s"'`}])(?:(?:[^\s"'`{}[\]:]+(?:\[[^\]\s"'`{}]*\])?|\[[^\]\s"'`{}]*\]):)*-?(?:[A-Za-z0-9_-]+-)?\[(?:[^\]"'`\s{}]|\$\{[^}]*\})+\](?:\/(?:\[[^\]]+\]|[A-Za-z0-9_.]+))?!?/g;
const CALC_START = /\bcalc\(/g;
const STYLE_OBJECT_START = /\bstyle\s*=\s*\{\s*\{/g;
const ANY_PX = /(?:\d+|\d*\.\d+)px\b/;
const ANY_PX_OR_INTERP = /(?:\d+|\d*\.\d+|\})px\b/;
const NON_FRACTIONAL_PX_OR_INTERP = /(?:(?<![.\d])-?\d+|\})px\b/;
const TOKEN_BLOCK_HEADER = /^(?:@theme(?:\s+inline)?|:root)$/;

function isQuarterStep(rawNumber: string): boolean {
  const dot = rawNumber.indexOf(".");
  if (dot === -1) return true;
  const frac = rawNumber.slice(dot + 1).replace(/0+$/, "");
  return frac === "" || frac === "25" || frac === "5" || frac === "75";
}

function hasImpreciseRemEm(text: string): boolean {
  for (const match of text.matchAll(REM_EM_LITERAL)) {
    const rawNumber = match[1];
    if (rawNumber !== undefined && !isQuarterStep(rawNumber)) return true;
  }
  return false;
}

function isAllowed(allowlist: readonly AllowEntry[], file: string, value: string): boolean {
  return allowlist.some((entry) => entry.file === file && entry.value === value);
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

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

function scanCss(file: string, cleaned: string, allowlist: readonly AllowEntry[]): string[] {
  const violations: string[] = [];
  const blockStack: boolean[] = [];
  let segmentStart = 0;

  const checkCssSegment = (segment: string, startIndex: number): void => {
    for (const match of segment.matchAll(WHOLE_PX)) {
      const value = match[0];
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, startIndex + match.index);
        violations.push(`${file}:${line}: unlisted CSS px literal "${value}"`);
      }
    }
    for (const match of segment.matchAll(REM_EM_LITERAL)) {
      const rawNumber = match[1];
      if (rawNumber === undefined || isQuarterStep(rawNumber)) continue;
      const value = match[0];
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, startIndex + match.index);
        violations.push(`${file}:${line}: unlisted CSS imprecise rem/em literal "${value}"`);
      }
    }
    for (const match of segment.matchAll(DECIMAL_PERCENT)) {
      const value = match[0];
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, startIndex + match.index);
        violations.push(`${file}:${line}: unlisted CSS decimal percent literal "${value}"`);
      }
    }
  };

  const checkStatement = (segment: string, startIndex: number): void => {
    const trimmed = segment.trim();
    const inTokenBlock = blockStack.at(-1) === true;
    const isTokenDefinition = inTokenBlock && /^--[A-Za-z0-9_-]+\s*:/.test(trimmed);
    if (isTokenDefinition) return;
    checkCssSegment(segment, startIndex);
  };

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "{") {
      const rawHeader = cleaned.slice(segmentStart, i);
      checkCssSegment(rawHeader, segmentStart);
      blockStack.push(TOKEN_BLOCK_HEADER.test(rawHeader.trim()));
      segmentStart = i + 1;
    } else if (ch === ";") {
      checkStatement(cleaned.slice(segmentStart, i), segmentStart);
      segmentStart = i + 1;
    } else if (ch === "}") {
      checkStatement(cleaned.slice(segmentStart, i), segmentStart);
      blockStack.pop();
      segmentStart = i + 1;
    }
  }
  checkStatement(cleaned.slice(segmentStart), segmentStart);
  return violations;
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

function checkStyleLiteral(
  file: string,
  cleaned: string,
  start: number,
  end: number,
  isTemplate: boolean,
  allowlist: readonly AllowEntry[],
  coveredSpans: Array<readonly [number, number]>,
  violations: string[],
): void {
  const content = cleaned.slice(start + 1, end - 1);
  const pxPattern = isTemplate ? ANY_PX_OR_INTERP : ANY_PX;
  const nonFracPxPattern = isTemplate ? NON_FRACTIONAL_PX_OR_INTERP : HAS_WHOLE_PX;

  if (pxPattern.test(content)) {
    coveredSpans.push([start, end]);
    if (!HAS_FRACTIONAL_PX.test(content) || nonFracPxPattern.test(content)) {
      if (!isAllowed(allowlist, file, content)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted style px value "${content}"`);
      }
    }
    return;
  }

  if (hasImpreciseRemEm(content)) {
    coveredSpans.push([start, end]);
    if (!isAllowed(allowlist, file, content)) {
      const line = lineNumberAt(cleaned, start);
      violations.push(`${file}:${line}: unlisted style imprecise rem/em value "${content}"`);
    }
    return;
  }

  if (HAS_DECIMAL_PERCENT.test(content)) {
    coveredSpans.push([start, end]);
    if (!isAllowed(allowlist, file, content)) {
      const line = lineNumberAt(cleaned, start);
      violations.push(`${file}:${line}: unlisted style decimal percent value "${content}"`);
    }
  }
}

function scanStyleObjects(
  file: string,
  cleaned: string,
  allowlist: readonly AllowEntry[],
  coveredSpans: Array<readonly [number, number]>,
): string[] {
  const violations: string[] = [];

  for (const match of cleaned.matchAll(STYLE_OBJECT_START)) {
    const objectStart = match.index + match[0].length - 1;
    let depth = 1;
    let i = objectStart + 1;

    while (i < cleaned.length && depth > 0) {
      const ch = cleaned[i];
      if (ch === '"' || ch === "'") {
        const end = readQuotedLiteral(cleaned, i);
        checkStyleLiteral(file, cleaned, i, end, false, allowlist, coveredSpans, violations);
        i = end;
        continue;
      }
      if (ch === "`") {
        const end = readTemplateLiteral(cleaned, i);
        checkStyleLiteral(file, cleaned, i, end, true, allowlist, coveredSpans, violations);
        i = end;
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      i += 1;
    }
  }

  return violations;
}

function scanScript(file: string, cleaned: string, allowlist: readonly AllowEntry[]): string[] {
  const violations: string[] = [];
  const coveredSpans: Array<readonly [number, number]> = [];

  for (const match of cleaned.matchAll(TAILWIND_ARBITRARY_TOKEN)) {
    const value = match[0];
    const start = match.index;
    if (ANY_PX_OR_INTERP.test(value)) {
      coveredSpans.push([start, start + value.length]);
      if (HAS_FRACTIONAL_PX.test(value)) continue;
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted arbitrary px value "${value}"`);
      }
      continue;
    }
    if (hasImpreciseRemEm(value)) {
      coveredSpans.push([start, start + value.length]);
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted arbitrary imprecise rem/em value "${value}"`);
      }
      continue;
    }
    if (HAS_DECIMAL_PERCENT.test(value)) {
      coveredSpans.push([start, start + value.length]);
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted arbitrary decimal percent value "${value}"`);
      }
    }
  }

  violations.push(...scanStyleObjects(file, cleaned, allowlist, coveredSpans));

  for (const match of cleaned.matchAll(CALC_START)) {
    const start = match.index;
    const insideCovered = coveredSpans.some(([from, to]) => start >= from && start < to);
    if (insideCovered) continue;
    let depth = 0;
    let end = start + match[0].length - 1;
    for (let i = end; i < cleaned.length; i += 1) {
      if (cleaned[i] === "(") depth += 1;
      else if (cleaned[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (depth !== 0) continue;
    const value = cleaned.slice(start, end);
    if (ANY_PX.test(value)) {
      if (HAS_FRACTIONAL_PX.test(value)) continue;
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted calc with px "${value}"`);
      }
      continue;
    }
    if (hasImpreciseRemEm(value)) {
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted calc with imprecise rem/em "${value}"`);
      }
      continue;
    }
    if (HAS_DECIMAL_PERCENT.test(value)) {
      if (!isAllowed(allowlist, file, value)) {
        const line = lineNumberAt(cleaned, start);
        violations.push(`${file}:${line}: unlisted calc with decimal percent "${value}"`);
      }
    }
  }

  return violations;
}

function scanFile(file: string, source: string, allowlist: readonly AllowEntry[]): string[] {
  const isCss = file.endsWith(".css");
  const cleaned = stripComments(source, isCss);
  const violations: string[] = [];

  for (const match of cleaned.matchAll(FRACTIONAL_PX)) {
    const line = lineNumberAt(cleaned, match.index);
    violations.push(`${file}:${line}: fractional px value "${match[0]}"`);
  }

  if (isCss) {
    violations.push(...scanCss(file, cleaned, allowlist));
  } else {
    violations.push(...scanScript(file, cleaned, allowlist));
  }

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

  for (const file of CHECKED_FILES) {
    test(`${file} has no fractional px or unlisted px, rem/em, or decimal percent values`, () => {
      const source = fs.readFileSync(path.join(ROOT, file), "utf8");
      expect(scanFile(file, source, ALLOWLIST)).toEqual([]);
    });
  }

  test("the scanner catches fractional px, arbitrary Tailwind px, calc with px, style px, and CSS px", () => {
    expect(scanFile("a.css", ":root { --w3-line: 1px; --w3-bad: 1.5px; }", [])).toEqual([
      'a.css:1: fractional px value "1.5px"',
    ]);
    expect(scanFile("a.css", "@theme inline { --w3-gap: 4px; }\n.x { gap: 4px; }", [])).toEqual([
      'a.css:2: unlisted CSS px literal "4px"',
    ]);
    expect(scanFile("a.css", "@media (min-width: 1024px) { .x { color: red; } }", [])).toEqual([
      'a.css:1: unlisted CSS px literal "1024px"',
    ]);
    expect(
      scanFile("a.css", '@media (width < 48rem) { [style*="10px"] { color: red; } }', []),
    ).toEqual(['a.css:1: unlisted CSS px literal "10px"']);
    expect(
      scanFile("a.css", ".x { gap: 4px; }", [{ file: "a.css", value: "4px", reason: "test" }]),
    ).toEqual([]);
    expect(
      scanFile(
        "a.tsx",
        'const cls = "w-[48px] h-[12.5px] max-w-[calc(100%-20px)]";\nconst dyn = `top-[${n}px]`;\nconst s = "calc(50% - var(--gap) - 10px)";',
        [],
      ),
    ).toEqual([
      'a.tsx:1: fractional px value "12.5px"',
      'a.tsx:1: unlisted arbitrary px value "w-[48px]"',
      'a.tsx:1: unlisted arbitrary px value "max-w-[calc(100%-20px)]"',
      'a.tsx:2: unlisted arbitrary px value "top-[${n}px]"',
      'a.tsx:3: unlisted calc with px "calc(50% - var(--gap) - 10px)"',
    ]);
    expect(
      scanFile(
        "a.tsx",
        '<div style={{ width: "10px", left: `${x}px` }} />\n<div style={{ left: x, top, width: boxWidth, transform: `${p}%` }} />',
        [],
      ),
    ).toEqual([
      'a.tsx:1: unlisted style px value "10px"',
      'a.tsx:1: unlisted style px value "${x}px"',
    ]);
    expect(
      scanFile("a.tsx", '<div className="w-[48px]" style={{ width: "10px" }} />', [
        { file: "a.tsx", value: "w-[48px]", reason: "corner case" },
        { file: "a.tsx", value: "10px", reason: "corner case" },
      ]),
    ).toEqual([]);
  });

  test("the scanner catches imprecise rem/em and decimal % in Tailwind, style props, and CSS", () => {
    expect(
      scanFile(
        "a.tsx",
        'const cls = "w-[6.5625rem] gap-[0.3rem] tracking-[0.03em] w-[33.333%] max-w-[calc(100%-6.5625rem)] w-[calc(33.333%-1rem)]";\nconst ok = "w-[1.75rem] p-[0.25em] h-[2rem] w-[50%] max-w-[calc(100%-1.5rem)]";',
        [],
      ),
    ).toEqual([
      'a.tsx:1: unlisted arbitrary imprecise rem/em value "w-[6.5625rem]"',
      'a.tsx:1: unlisted arbitrary imprecise rem/em value "gap-[0.3rem]"',
      'a.tsx:1: unlisted arbitrary imprecise rem/em value "tracking-[0.03em]"',
      'a.tsx:1: unlisted arbitrary decimal percent value "w-[33.333%]"',
      'a.tsx:1: unlisted arbitrary imprecise rem/em value "max-w-[calc(100%-6.5625rem)]"',
      'a.tsx:1: unlisted arbitrary decimal percent value "w-[calc(33.333%-1rem)]"',
    ]);
    expect(
      scanFile(
        "a.tsx",
        '<div style={{ width: "6.5625rem", marginLeft: "0.3em", left: "33.333%", top: `calc(${y}% - 0.3rem)` }} />\n<div style={{ width: "1.75rem", padding: "0.5em", left: "50%", top: `${p}%` }} />',
        [],
      ),
    ).toEqual([
      'a.tsx:1: unlisted style imprecise rem/em value "6.5625rem"',
      'a.tsx:1: unlisted style imprecise rem/em value "0.3em"',
      'a.tsx:1: unlisted style decimal percent value "33.333%"',
      'a.tsx:1: unlisted style imprecise rem/em value "calc(${y}% - 0.3rem)"',
    ]);
    expect(
      scanFile(
        "a.css",
        ":root { --w3-ok: 0.3rem; --w3-stop: 33.333%; }\n@media (width < 48rem) { .x { width: 1.75rem; padding: 0.25em; height: 100%; } }\n@media (min-width: 64.1rem) { .y { width: 6.5625rem; letter-spacing: 0.03em; left: 33.333%; } }",
        [],
      ),
    ).toEqual([
      'a.css:3: unlisted CSS imprecise rem/em literal "64.1rem"',
      'a.css:3: unlisted CSS imprecise rem/em literal "6.5625rem"',
      'a.css:3: unlisted CSS imprecise rem/em literal "0.03em"',
      'a.css:3: unlisted CSS decimal percent literal "33.333%"',
    ]);
    expect(
      scanFile(
        "a.tsx",
        '<div className="w-[6.5625rem] w-[33.333%]" style={{ width: "0.3rem", left: "33.333%" }} />',
        [
          { file: "a.tsx", value: "w-[6.5625rem]", reason: "corner case" },
          { file: "a.tsx", value: "w-[33.333%]", reason: "corner case" },
          { file: "a.tsx", value: "0.3rem", reason: "corner case" },
          { file: "a.tsx", value: "33.333%", reason: "corner case" },
        ],
      ),
    ).toEqual([]);
    expect(
      scanFile("a.css", ".y { width: 6.5625rem; left: 33.333%; }", [
        { file: "a.css", value: "6.5625rem", reason: "corner case" },
        { file: "a.css", value: "33.333%", reason: "corner case" },
      ]),
    ).toEqual([]);
  });

  test("a long variant chain is scanned in linear time (under 100 ms)", () => {
    const unmatched = `const cls = "${"a:".repeat(50)}w-10";`;
    const matched = `const cls = "${"a:".repeat(50)}w-[10px] hover:data-[x=1]:w-[10px] [--x:10px] top-[-10px]";`;
    const start = performance.now();
    expect(scanFile("a.tsx", unmatched, [])).toEqual([]);
    expect(scanFile("a.tsx", matched, [])).toEqual([
      `a.tsx:1: unlisted arbitrary px value "${"a:".repeat(50)}w-[10px]"`,
      'a.tsx:1: unlisted arbitrary px value "hover:data-[x=1]:w-[10px]"',
      'a.tsx:1: unlisted arbitrary px value "[--x:10px]"',
      'a.tsx:1: unlisted arbitrary px value "top-[-10px]"',
    ]);
    expect(performance.now() - start).toBeLessThan(100);
  });
});
