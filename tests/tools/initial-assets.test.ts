import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { checkBundle, initialAssets } from "../../tools/initial-assets.ts";
import { emptyDir } from "../extraction/helpers.ts";

test("a cycle in static startup imports fails the build", () => {
  const dist = emptyDir();
  mkdirSync(join(dist, ".vite"));
  const manifest = {
    "index.html": { file: "assets/app.js", imports: ["base"] },
    base: { file: "assets/base.js", imports: ["drag"] },
    drag: { file: "assets/drag.js", imports: ["base"] },
  };
  writeFileSync(join(dist, ".vite/manifest.json"), JSON.stringify(manifest));
  expect(() => initialAssets(dist)).toThrow("base -> drag -> base");
});

test("initial assets follow static imports once and keep conditional chunks separate", () => {
  const dist = emptyDir();
  mkdirSync(join(dist, ".vite"));
  mkdirSync(join(dist, "assets"));
  const file = (name: string) => ({ file: `assets/${name}.js` });
  const manifest = {
    "index.html": {
      ...file("app"),
      imports: ["shared"],
      css: ["assets/base.css"],
      dynamicImports: ["save"],
    },
    shared: file("shared"),
    save: file("save"),
    "src/i18n/locales/en/ui.json": file("en"),
    "src/i18n/locales/ru/ui.json": file("ru"),
    "src/agent.ts": file("agent"),
    "src/routes/About.tsx": file("about"),
    "src/routes/EntityIndex.tsx": file("index"),
    "src/routes/Home.tsx": {
      ...file("home"),
      imports: ["shared", "art"],
      css: ["assets/home.css"],
    },
    art: { ...file("art"), imports: ["shared"] },
    "src/routes/RegionRoute.tsx": file("guide"),
    "src/routes/Region.tsx": { ...file("map"), imports: ["shared"] },
    "src/ui/PanelSheet.tsx": { ...file("sheet"), dynamicImports: ["driver"] },
    driver: { ...file("driver"), imports: ["shared", "physics"] },
    physics: file("physics"),
    "src/items/ItemDialog.tsx": file("dialog"),
    "src/monsters/full/MonsterEntry.tsx": file("monster"),
  };
  writeFileSync(join(dist, ".vite/manifest.json"), JSON.stringify(manifest));
  const assetsFor = initialAssets(dist);
  expect(assetsFor("home", "en", true).extra).toEqual([
    "assets/en.js",
    "assets/home.js",
    "assets/home.css",
    "assets/art.js",
  ]);
  expect(assetsFor("items", "ru", true, true).extra).toEqual([
    "assets/en.js",
    "assets/ru.js",
    "assets/guide.js",
    "assets/map.js",
    "assets/dialog.js",
    "assets/agent.js",
    "assets/sheet.js",
    "assets/driver.js",
    "assets/physics.js",
  ]);
  expect(assetsFor("bestiary", "en", false).extra).toEqual([
    "assets/en.js",
    "assets/guide.js",
    "assets/map.js",
    "assets/monster.js",
  ]);
  for (const chunk of Object.values(manifest)) writeFileSync(join(dist, chunk.file), "");
  writeFileSync(join(dist, "assets/base.css"), "");
  writeFileSync(join(dist, "assets/home.css"), "");
  expect(checkBundle(dist)).toEqual([]);
  writeFileSync(join(dist, "assets/about.js"), randomBytes(330000));
  expect(checkBundle(dist)).toEqual([expect.stringContaining("about en JS gzip bytes")]);
  writeFileSync(
    join(dist, "assets/home.css"),
    JSON.stringify(Array.from({ length: 20000 }, (_, i) => i)),
  );
  for (let i = 0; i < 4; i++)
    writeFileSync(join(dist, `assets/face-${i}.woff2`), Buffer.alloc(25000));
  const problems = checkBundle(dist);
  expect(problems).toContainEqual(expect.stringContaining("font count"));
  expect(problems).toContainEqual(expect.stringContaining("font bytes"));
  expect(problems).toContainEqual(expect.stringContaining("home en CSS gzip bytes"));
  expect(problems.some((line) => line.includes("region"))).toBe(false);
});
