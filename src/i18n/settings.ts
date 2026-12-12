// Shared by the runtime, the i18next-cli config and the generated types.
export const defaultNS = "ui";
export const locales = ["en", "ru"] as const;
export const defaultLocale = locales[0];

export function translationOptions(language?: string) {
  return {
    lng: language ?? defaultLocale,
    fallbackLng: defaultLocale,
    ns: [defaultNS],
    defaultNS,
    interpolation: { escapeValue: false },
  };
}
