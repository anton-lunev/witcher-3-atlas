// A dynamic import per script, so another locale never fetches that CSS.
const LOADERS: Readonly<Record<string, () => Promise<unknown>>> = {
  ar: () => import("@fontsource-variable/noto-sans-arabic"),
  ja: () => import("@fontsource-variable/noto-serif-jp"),
  ko: () => import("@fontsource/nanum-myeongjo/400.css"),
  "zh-Hans": () => import("@fontsource-variable/noto-sans-sc"),
  "zh-Hant": () => import("@fontsource-variable/noto-sans-tc"),
};

export async function loadLocaleFont(lang: string): Promise<void> {
  const load = LOADERS[lang] ?? LOADERS[lang.split("-")[0] ?? ""];
  if (load !== undefined) await load();
}
