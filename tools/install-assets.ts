import { readFileSync } from "node:fs";
import { createInstance } from "i18next";
import sharp from "sharp";
import en from "../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../src/i18n/locales/ru/ui.json" with { type: "json" };
import type { Locale } from "../src/i18n/locales.ts";
import { locales, translationOptions } from "../src/i18n/settings.ts";

export const panel = "#0e0d0c";

export const manifestPath = (lang: Locale) =>
  lang === "ru" ? "/ru/manifest.webmanifest" : "/manifest.webmanifest";

export async function manifests(englishPrefix = false) {
  const i18n = createInstance();
  await i18n.init({ ...translationOptions(), resources: { en: { ui: en }, ru: { ui: ru } } });
  const manifest = (lang: Locale) => {
    const t = i18n.getFixedT(lang);
    return {
      name: t("app.title"),
      short_name: t("app.shortName"),
      description: t("seo.home.description"),
      lang,
      dir: "ltr",
      id: "/",
      start_url: lang === "ru" ? "/ru" : englishPrefix ? "/en" : "/",
      scope: "/",
      display: "standalone",
      background_color: panel,
      theme_color: panel,
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
      categories: ["games", "navigation"],
    };
  };
  return { en: manifest("en"), ru: manifest("ru") };
}

// ICO stores a six-byte header, a directory entry per image and the PNGs themselves.
function ico(images: Array<Buffer>) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  for (const [index, png] of images.entries()) {
    const entry = 6 + index * 16;
    header[entry] = png.readUInt32BE(16);
    header[entry + 1] = png.readUInt32BE(20);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  }
  return Buffer.concat([header, ...images]);
}

export async function installAssets(englishPrefix = false) {
  const svg = readFileSync("src/assets/icon.svg");
  const render = (size: number) => sharp(svg).resize(size);
  const files = new Map<string, Buffer>();
  files.set("/favicon.svg", svg);
  files.set(
    "/favicon.ico",
    ico(await Promise.all([16, 32, 48].map((size) => render(size).png().toBuffer()))),
  );
  files.set(
    "/apple-touch-icon.png",
    await render(180).flatten({ background: panel }).png().toBuffer(),
  );
  for (const size of [192, 512])
    files.set(`/icon-${size}.png`, await render(size).png().toBuffer());
  // Inset the compass tips inside the maskable icon's 80% safe circle.
  files.set(
    "/icon-maskable-512.png",
    await render(448)
      .flatten({ background: panel })
      .extend({ top: 32, bottom: 32, left: 32, right: 32, background: panel })
      .png()
      .toBuffer(),
  );
  const apps = await manifests(englishPrefix);
  for (const lang of locales) {
    const app = apps[lang];
    files.set(manifestPath(lang), Buffer.from(JSON.stringify(app)));
  }
  return { apps, files };
}
