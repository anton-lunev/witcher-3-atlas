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
const HAS_FRACTIONAL_PX = /(?:\d+\.\d+|\.\d+)px\b/;
const WHOLE_PX = /(?<![.\d])-?\d+px\b/g;
const HAS_WHOLE_PX = /(?<![.\d])-?\d+px\b/;
const TAILWIND_ARBITRARY_TOKEN =
  /(?<=^|[\s"'`}])(?:(?:[^\s"'`{}[\]:]+(?:\[[^\]\s"'`{}]*\])?|\[[^\]\s"'`{}]*\]):)*-?(?:[A-Za-z0-9_-]+-)?\[(?:[^\]"'`\s{}]|\$\{[^}]*\})+\](?:\/(?:\[[^\]]+\]|[A-Za-z0-9_.]+))?!?/g;
const CALC_START = /\bcalc\(/g;
const STYLE_OBJECT_START = /\bstyle\s*=\s*\{\s*\{/g;
const ANY_PX = /(?:\d+|\d*\.\d+)px\b/;
const ANY_PX_OR_INTERP = /(?:\d+|\d*\.\d+|\})px\b/;
const NON_FRACTIONAL_PX_OR_INTERP = /(?:(?<![.\d])-?\d+|\})px\b/;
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

  const checkWholePx = (segment: string, startIndex: number): void => {
    for (const match of segment.matchAll(WHOLE_PX)) {
      const value = match[0];
      const allowed = allowlist.some((entry) => entry.file === file && entry.value === value);
      if (!allowed) {
        const line = lineNumberAt(cleaned, startIndex + match.index);
        violations.push(`${file}:${line}: unlisted CSS px literal "${value}"`);
      }
    }
  };

  const checkStatement = (segment: string, startIndex: number): void => {
    const trimmed = segment.trim();
    const inTokenBlock = blockStack.at(-1) === true;
    const isTokenDefinition = inTokenBlock && /^--[A-Za-z0-9_-]+\s*:/.test(trimmed);
    if (isTokenDefinition) return;
    checkWholePx(segment, startIndex);
  };

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "{") {
      const rawHeader = cleaned.slice(segmentStart, i);
      checkWholePx(rawHeader, segmentStart);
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
        const content = cleaned.slice(i + 1, end - 1);
        if (ANY_PX.test(content)) {
          coveredSpans.push([i, end]);
          if (!HAS_FRACTIONAL_PX.test(content) || HAS_WHOLE_PX.test(content)) {
            const allowed = allowlist.some(
              (entry) => entry.file === file && entry.value === content,
            );
            if (!allowed) {
              const line = lineNumberAt(cleaned, i);
              violations.push(`${file}:${line}: unlisted style px value "${content}"`);
            }
          }
        }
        i = end;
        continue;
      }
      if (ch === "`") {
        const end = readTemplateLiteral(cleaned, i);
        const content = cleaned.slice(i + 1, end - 1);
        if (ANY_PX_OR_INTERP.test(content)) {
          coveredSpans.push([i, end]);
          if (!HAS_FRACTIONAL_PX.test(content) || NON_FRACTIONAL_PX_OR_INTERP.test(content)) {
            const allowed = allowlist.some(
              (entry) => entry.file === file && entry.value === content,
            );
            if (!allowed) {
              const line = lineNumberAt(cleaned, i);
              violations.push(`${file}:${line}: unlisted style px value "${content}"`);
            }
          }
        }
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
    if (!ANY_PX_OR_INTERP.test(value)) continue;
    const start = match.index;
    coveredSpans.push([start, start + value.length]);
    if (HAS_FRACTIONAL_PX.test(value)) continue;
    const allowed = allowlist.some((entry) => entry.file === file && entry.value === value);
    if (!allowed) {
      const line = lineNumberAt(cleaned, start);
      violations.push(`${file}:${line}: unlisted arbitrary px value "${value}"`);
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
    if (!ANY_PX.test(value)) continue;
    if (HAS_FRACTIONAL_PX.test(value)) continue;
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
