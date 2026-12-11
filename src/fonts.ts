// A dynamic import per script, so another locale never fetches that CSS.
const LOADERS: Readonly<Record<string, () => Promise<unknown>>> = {
  ar: () => import("@fontsource-variable/noto-sans-arabic"),
  ja: () => import("@fontsource-variable/noto-serif-jp"),
  ko: () => import("@fontsource/nanum-myeongjo/400.css"),
  "zh-Hans": () => import("@fontsource-variable/noto-sans-sc"),
  "zh-Hant": () => import("@fontsource-variable/noto-sans-tc"),
};

// A letter from each `unicode-range` file of the atlas face that a locale needs. The map's canvas
// draws in the fallback face until that file has loaded; `document.fonts.ready` does not wait for it.
const SUBSET_LETTERS: Readonly<Record<string, string>> = { ru: "Ж" };

export async function loadLocaleFont(lang: string): Promise<void> {
  const language = lang.split("-")[0] ?? "";
  const load = LOADERS[lang] ?? LOADERS[language];
  if (load !== undefined) await load();
  const letter = SUBSET_LETTERS[language];
  if (letter === undefined || typeof document === "undefined") return;
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-w3").trim();
  // A face that fails to load leaves the fallback, as an unloaded one would.
  await document.fonts.load(`1em ${family}`, letter).catch(() => []);
}
