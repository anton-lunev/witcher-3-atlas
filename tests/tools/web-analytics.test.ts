import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { expect, test } from "vitest";
import { checkWebAnalytics } from "../../tools/validate-dist.ts";
import {
  BEACON_SRC,
  beaconTag,
  webAnalytics,
  webAnalyticsToken,
} from "../../tools/web-analytics.ts";
import { tempDir } from "../extraction/helpers.ts";

const TOKEN = "0123456789abcdef0123456789abcdef";
const beacons = (html: string) => html.split(BEACON_SRC).length - 1;

async function builtIndex(token: string | undefined): Promise<string> {
  const root = tempDir("atlas-beacon-");
  writeFileSync(join(root, "main.js"), "document.title = 'x';\n");
  writeFileSync(
    join(root, "index.html"),
    '<!doctype html>\n<html lang="en">\n  <head><title>x</title></head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/main.js"></script>\n  </body>\n</html>\n',
  );
  await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [webAnalytics("build", { ATLAS_WEB_ANALYTICS_TOKEN: token })],
    build: { outDir: join(root, "dist") },
  });
  return readFileSync(join(root, "dist/index.html"), "utf8");
}

test("a build with a token carries one beacon with that token, and one without carries none", async () => {
  const withToken = await builtIndex(TOKEN);
  expect(beacons(withToken)).toBe(1);
  expect(withToken).toContain(`data-cf-beacon='{"token":"${TOKEN}"}'`);

  expect(beacons(await builtIndex(undefined))).toBe(0);
  expect(webAnalyticsToken({ ATLAS_WEB_ANALYTICS_TOKEN: "" })).toBeUndefined();
});

test("the dev server ignores the build token, even when malformed", () => {
  for (const token of [TOKEN, "invalid"])
    expect(webAnalytics("serve", { ATLAS_WEB_ANALYTICS_TOKEN: token })).toBe(false);
});

test("a malformed token stops the build", () => {
  for (const token of ["0123", `${TOKEN}0`, "0123456789abcdef0123456789abcdeg", `"${TOKEN}"`])
    expect(() => webAnalytics("build", { ATLAS_WEB_ANALYTICS_TOKEN: token }), token).toThrow(
      /ATLAS_WEB_ANALYTICS_TOKEN/u,
    );
});

const page = (body: string) => `<!doctype html><html><body>${body}</body></html>`;

function dist(pages: Record<string, string>, frame?: string): string {
  const dir = tempDir("atlas-beacon-dist-");
  for (const [name, html] of Object.entries(pages)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), html);
  }
  if (frame !== undefined) {
    mkdirSync(join(dir, "pages/en"), { recursive: true });
    writeFileSync(
      join(dir, "pages/en/frames.json"),
      JSON.stringify({ lang: "en", regions: { land: frame }, fallback: frame, notFound: frame }),
    );
  }
  return dir;
}

test("with a token, every page and Worker frame must carry its beacon exactly once", () => {
  const tag = beaconTag(TOKEN);
  const good = dist({ "index.html": page(tag), "en/items.html": page(tag) }, page(tag));
  expect(checkWebAnalytics(good, TOKEN, true)).toEqual({ problems: [], warnings: [] });

  const twice = dist({ "index.html": page(tag + tag) });
  expect(checkWebAnalytics(twice, TOKEN, false).problems).toEqual([
    expect.stringContaining("index.html"),
  ]);
  const other = dist({ "index.html": page(beaconTag("f".repeat(32))) });
  expect(checkWebAnalytics(other, TOKEN, true).problems).toHaveLength(1);
  const frameless = dist({ "index.html": page(tag) }, page(""));
  expect(checkWebAnalytics(frameless, TOKEN, true).problems).toEqual([
    expect.stringContaining("frames.json land"),
  ]);
});

test("without a token, a deploy warns when no page carries the beacon but does not fail", () => {
  const bare = dist({ "index.html": page(""), "404.html": page("") });
  expect(checkWebAnalytics(bare, undefined, true)).toEqual({
    problems: [],
    warnings: [expect.stringContaining("ATLAS_WEB_ANALYTICS_TOKEN")],
  });
  expect(checkWebAnalytics(bare, undefined, false)).toEqual({ problems: [], warnings: [] });
  const carried = dist({ "index.html": page(beaconTag(TOKEN)) });
  expect(checkWebAnalytics(carried, undefined, true).warnings).toEqual([]);
});

test("only HTML and Worker frames count, including nested pages and both 404s", () => {
  const tag = beaconTag(TOKEN);
  const dir = dist({
    "index.html": page(tag),
    "404.html": page(""),
    "ru/bestiary/monster.html": page(""),
    "og/share.png": "",
    "readme/demo.webp": "",
    "pages/ru/frames.json": JSON.stringify({
      lang: "ru",
      regions: { land: page(tag) },
      fallback: page(""),
      notFound: page(""),
    }),
  });
  const [problem] = checkWebAnalytics(dir, TOKEN, true).problems;
  expect(problem).toContain("4 pages");
  for (const name of [
    "404.html",
    "ru/bestiary/monster.html",
    "frames.json fallback",
    "frames.json notFound",
  ])
    expect(problem).toContain(name);
});

test("a broken frame file is reported by name without aborting validation", () => {
  const dir = dist({ "pages/en/frames.json": "{" });
  expect(checkWebAnalytics(dir, TOKEN, true).problems).toContain(
    "unreadable: pages/en/frames.json",
  );
});
