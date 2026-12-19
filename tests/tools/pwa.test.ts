import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { installAssets } from "../../tools/install-assets.ts";
import { precache } from "../../tools/initial-assets.ts";
import { checkPwa } from "../../tools/validate-dist.ts";
import { tempDir } from "../extraction/helpers.ts";

test("both install manifests launch their own language under the same app identity", async () => {
  const { files } = await installAssets();
  for (const [lang, ui, start] of [
    ["en", en, "/"],
    ["ru", ru, "/ru/"],
  ] as const) {
    expect(JSON.parse(files.get(start + "manifest.webmanifest")!.toString())).toMatchObject({
      id: "/",
      scope: "/",
      start_url: start,
      display: "standalone",
      lang,
      dir: "ltr",
      name: ui.app.title,
      short_name: ui.app.shortName,
      description: ui.seo.home.description,
      categories: ["games", "navigation"],
      icons: [
        { src: "/icon-192.png", purpose: "any" },
        { src: "/icon-512.png", purpose: "any" },
        { src: "/icon-maskable-512.png", purpose: "maskable" },
      ],
    });
  }
});

test("the icon files carry the declared PNG dimensions, including each ICO entry", async () => {
  const { files } = await installAssets();
  const ico = files.get("/favicon.ico")!;
  expect(ico.readUInt16LE(4)).toBe(3);
  for (const [i, size] of [16, 32, 48].entries()) {
    const entry = 6 + 16 * i;
    const offset = ico.readUInt32LE(entry + 12);
    const image = ico.subarray(offset, offset + ico.readUInt32LE(entry + 8));
    expect(await sharp(image).metadata()).toMatchObject({
      format: "png",
      width: size,
      height: size,
    });
  }
  for (const [name, size] of [
    ["apple-touch-icon", 180],
    ["icon-192", 192],
    ["icon-512", 512],
    ["icon-maskable-512", 512],
  ] as const) {
    const image = await sharp(files.get("/" + name + ".png")).metadata();
    expect(image).toMatchObject({ format: "png", width: size, height: size });
    if (name === "apple-touch-icon") expect(image.hasAlpha).toBe(false);
  }
});

test("install follows shared static imports, startup styles and fonts without pulling the map", () => {
  const dist = tempDir("atlas-precache-");
  mkdirSync(join(dist, ".vite"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "assets/font.woff2"), "");
  writeFileSync(
    join(dist, ".vite/manifest.json"),
    JSON.stringify({
      "index.html": {
        file: "assets/main.js",
        imports: ["shared"],
        css: ["assets/main.css"],
        dynamicImports: ["map"],
      },
      shared: { file: "assets/shared.js" },
      "src/routes/Home.tsx": { file: "assets/home.js", imports: ["shared"] },
      "src/i18n/locales/en/ui.json": { file: "assets/en.js" },
      "src/i18n/locales/ru/ui.json": { file: "assets/ru.js" },
      map: { file: "assets/map.js" },
    }),
  );
  expect(precache(dist, false)).toEqual([
    "/",
    "/assets/main.js",
    "/assets/main.css",
    "/assets/shared.js",
    "/assets/en.js",
    "/assets/ru.js",
    "/assets/home.js",
    "/assets/font.woff2",
  ]);
});

test("validation identifies broken install files and duplicate head tags in Worker frames", async () => {
  const dist = tempDir("atlas-install-");
  const { files } = await installAssets();
  mkdirSync(join(dist, "ru"));
  for (const [url, file] of files) writeFileSync(join(dist, url), file);
  writeFileSync(join(dist, "ru/manifest.webmanifest"), "{}");
  writeFileSync(join(dist, "icon-192.png"), files.get("/icon-512.png")!);
  const dir = join(dist, "pages/ru");
  mkdirSync(dir, { recursive: true });
  const link = '<link rel="manifest" href="/ru/manifest.webmanifest">';
  const html = `<html lang="ru"><head>${link}${link}</head></html>`;
  writeFileSync(
    join(dir, "frames.json"),
    JSON.stringify({ lang: "ru", regions: { map: html }, fallback: html, notFound: html }),
  );
  expect(await checkPwa(dist)).toEqual(
    expect.arrayContaining([
      "invalid manifest: /ru/manifest.webmanifest",
      "expected 192x192 PNG: /icon-192.png",
      "manifest link: pages/ru/frames.json map",
      "manifest link: pages/ru/frames.json fallback",
      "theme-color: pages/ru/frames.json notFound",
    ]),
  );
});
