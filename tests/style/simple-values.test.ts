import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

interface AllowEntry {
  readonly file: string;
  readonly value: string;
  readonly reason: string;
}

const CHECKED_FILES: readonly string[] = ["src/index.css", "src/map/atlas-map.css"];

const ALLOWLIST: readonly AllowEntry[] = [];

const ROOT = path.resolve(import.meta.dirname, "../..");
const FRACTIONAL_PX = /(?:\d+\.\d+|\.\d+)px\b/g;
const WHOLE_PX = /(?<![.\d])-?\d+px\b/g;
const TAILWIND_ARBITRARY_PX =
  /(?:[^\s"'`{}[\]]+(?:\[[^\]]*\])?:)*-?(?:[A-Za-z0-9_-]+-)?\[[^\]"'`\s{}]*(?:\d+|\d*\.\d+)px\b[^\]"'`\s{}]*\](?:\/(?:\[[^\]]+\]|[A-Za-z0-9_.]+))?!?/g;
const CALC_START = /\bcalc\(/g;
const ANY_PX = /(?:\d+|\d*\.\d+)px\b/;
const TOKEN_BLOCK_HEADER = /^(?:@theme(?:\s+inline)?|:root)$/;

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

  const checkStatement = (segment: string, startIndex: number): void => {
    const trimmed = segment.trim();
    const inTokenBlock = blockStack.at(-1) === true;
    const isTokenDefinition = inTokenBlock && /^--[A-Za-z0-9_-]+\s*:/.test(trimmed);
    if (isTokenDefinition) return;

    for (const match of segment.matchAll(WHOLE_PX)) {
      const value = match[0];
      const allowed = allowlist.some((entry) => entry.file === file && entry.value === value);
      if (!allowed) {
        const line = lineNumberAt(cleaned, startIndex + match.index);
        violations.push(`${file}:${line}: unlisted CSS px literal "${value}"`);
      }
    }
  };

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "{") {
      const header = cleaned.slice(segmentStart, i).trim();
      blockStack.push(TOKEN_BLOCK_HEADER.test(header));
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

function scanScript(file: string, cleaned: string, allowlist: readonly AllowEntry[]): string[] {
  const violations: string[] = [];
  const bracketSpans: Array<readonly [number, number]> = [];

  for (const match of cleaned.matchAll(TAILWIND_ARBITRARY_PX)) {
    const value = match[0];
    const start = match.index;
    bracketSpans.push([start, start + value.length]);
    if (FRACTIONAL_PX.test(value)) {
      FRACTIONAL_PX.lastIndex = 0;
      continue;
    }
    FRACTIONAL_PX.lastIndex = 0;
    const allowed = allowlist.some((entry) => entry.file === file && entry.value === value);
    if (!allowed) {
      const line = lineNumberAt(cleaned, start);
      violations.push(`${file}:${line}: unlisted arbitrary px value "${value}"`);
    }
  }

  for (const match of cleaned.matchAll(CALC_START)) {
    const start = match.index;
    const insideBracket = bracketSpans.some(([from, to]) => start >= from && start < to);
    if (insideBracket) continue;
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
    if (!ANY_PX.test(value)) continue;
    if (FRACTIONAL_PX.test(value)) {
      FRACTIONAL_PX.lastIndex = 0;
      continue;
    }
    FRACTIONAL_PX.lastIndex = 0;
    const allowed = allowlist.some((entry) => entry.file === file && entry.value === value);
    if (!allowed) {
      const line = lineNumberAt(cleaned, start);
      violations.push(`${file}:${line}: unlisted calc with px "${value}"`);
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
  test("every allowlist entry names a checked file and carries a reason", () => {
    for (const entry of ALLOWLIST) {
      expect(CHECKED_FILES).toContain(entry.file);
      expect(entry.value.trim().length).toBeGreaterThan(0);
      expect(entry.reason.trim().length).toBeGreaterThan(0);
    }
  });

  for (const file of CHECKED_FILES) {
    test(`${file} has no fractional px or unlisted px values`, () => {
      const source = fs.readFileSync(path.join(ROOT, file), "utf8");
      expect(scanFile(file, source, ALLOWLIST)).toEqual([]);
    });
  }

  test("the scanner catches fractional px, arbitrary Tailwind px, calc with px, and unlisted CSS px", () => {
    expect(scanFile("a.css", ":root { --w3-line: 1px; --w3-bad: 1.5px; }", [])).toEqual([
      'a.css:1: fractional px value "1.5px"',
    ]);
    expect(scanFile("a.css", "@theme inline { --w3-gap: 4px; }\n.x { gap: 4px; }", [])).toEqual([
      'a.css:2: unlisted CSS px literal "4px"',
    ]);
    expect(
      scanFile("a.css", ".x { gap: 4px; }", [{ file: "a.css", value: "4px", reason: "test" }]),
    ).toEqual([]);
    expect(
      scanFile(
        "a.tsx",
        'const cls = "w-[48px] h-[12.5px] max-w-[calc(100%-20px)]";\nconst s = "calc(50% - var(--gap) - 10px)";',
        [],
      ),
    ).toEqual([
      'a.tsx:1: fractional px value "12.5px"',
      'a.tsx:1: unlisted arbitrary px value "w-[48px]"',
      'a.tsx:1: unlisted arbitrary px value "max-w-[calc(100%-20px)]"',
      'a.tsx:2: unlisted calc with px "calc(50% - var(--gap) - 10px)"',
    ]);
    expect(
      scanFile("a.tsx", 'const cls = "w-[48px]";', [
        { file: "a.tsx", value: "w-[48px]", reason: "corner case" },
      ]),
    ).toEqual([]);
  });
});
