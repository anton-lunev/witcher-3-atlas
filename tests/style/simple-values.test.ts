// The owner's CSS rules (docs/ui.md, CSS conventions): Tailwind's scale and the theme tokens, no
// fractional px, and an arbitrary px value only as a listed corner case with its reason.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

interface Allowed {
  readonly file: string;
  readonly value: string;
  readonly reason: string;
}

const CHECKED_FILES: ReadonlyArray<string> = [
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

const ALLOWLIST: ReadonlyArray<Allowed> = [];

const FRACTIONAL_PX = /\d*\.\d+px/g;
// A Tailwind arbitrary value, such as `w-[123px]` or `top-[calc(50%-10px)]`, that holds px.
const ARBITRARY_PX = /[\w:-]*\[[^\]\s]*?\d+px[^\]\s]*\]/g;
const PX = /\d+px/g;
// A custom property's definition, as a token in `@theme` or `:root` is written.
const TOKEN_DEFINITION = /^\s*--[\w-]+\s*:/;

const read = (file: string): string =>
  readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

function offenders(file: string, text: string): ReadonlyArray<string> {
  const found = [...text.matchAll(FRACTIONAL_PX)].map((match) => `fractional ${match[0]}`);
  if (file.endsWith(".css")) {
    for (const line of text.split("\n")) {
      if (TOKEN_DEFINITION.test(line)) continue;
      found.push(...[...line.matchAll(PX)].map((match) => match[0]));
    }
  } else {
    found.push(...[...text.matchAll(ARBITRARY_PX)].map((match) => match[0]));
  }
  return found.filter(
    (value) => !ALLOWLIST.some((allowed) => allowed.file === file && allowed.value === value),
  );
}

test.each(CHECKED_FILES)("%s uses whole values from the scale and the tokens", (file) => {
  expect(offenders(file, read(file))).toEqual([]);
});

test("every allowlist entry names a checked file, a value still in it, and a reason", () => {
  for (const allowed of ALLOWLIST) {
    expect(CHECKED_FILES).toContain(allowed.file);
    expect(read(allowed.file)).toContain(allowed.value);
    expect(allowed.reason).not.toBe("");
  }
});

test("the scanner finds fractional px, arbitrary px and calc with px", () => {
  expect(
    offenders("x.tsx", 'className="w-[123px] top-[calc(50%-10px)] h-[1.5px] gap-2.5 px-2"'),
  ).toEqual(["fractional 1.5px", "w-[123px]", "top-[calc(50%-10px)]", "h-[1.5px]"]);
  expect(offenders("x.css", ":root {\n  --w3-line: 1px;\n}\n.a {\n  top: 4px;\n}")).toEqual([
    "4px",
  ]);
});
