/**
 * The extra face for a locale whose script the condensed Latin family does not cover. Each loader is a
 * dynamic import, so Vite splits that CSS into its own file: a page in another locale never fetches
 * the CSS, and the font files load only when text in that script is drawn.
 */
const LOADERS: Readonly<Record<string, () => Promise<unknown>>> = {
  ar: () => import("@fontsource-variable/noto-sans-arabic"),
  ja: () => import("@fontsource-variable/noto-serif-jp"),
  ko: () => import("@fontsource/nanum-myeongjo/400.css"),
  "zh-Hans": () => import("@fontsource-variable/noto-sans-sc"),
  "zh-Hant": () => import("@fontsource-variable/noto-sans-tc"),
};

/** Load the face for a BCP 47 tag such as "ja" or "zh-Hant"; resolves at once for Latin and Cyrillic locales. */
export async function loadLocaleFont(lang: string): Promise<void> {
  const load = LOADERS[lang] ?? LOADERS[lang.split("-")[0] ?? ""];
  if (load !== undefined) await load();
}
