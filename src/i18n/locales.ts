import { locales } from "./settings.ts";

export type Locale = (typeof locales)[number];

export function isLocale(tag: string, shipped: ReadonlyArray<string> = locales): tag is Locale {
  return shipped.includes(tag);
}

// Only the first preference decides, by its language subtag (locales plan, section 6).
export function detectLocale<L extends string>(
  languages: ReadonlyArray<string>,
  shipped: readonly [L, ...Array<L>],
): L {
  const language = languages[0]?.split("-")[0]?.toLowerCase();
  return shipped.find((tag) => tag === language) ?? shipped[0];
}

export function browserLocale(): Locale {
  return detectLocale(typeof navigator === "undefined" ? [] : navigator.languages, locales);
}

// A language's name in that language, as a switch shows it to someone who cannot read the page.
export function localeName(tag: string): string {
  const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
  return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
}
