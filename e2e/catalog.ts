import en from "../src/i18n/locales/en/ui.json" with { type: "json" };

/** The English catalog, for the accessible names an end-to-end test looks up. */
export { en };

/** A catalog text with its `{{name}}` placeholders filled in; a missing value leaves nothing. */
export const fill = (text: string, values: Readonly<Record<string, string>>): string =>
  text.replaceAll(/\{\{(\w+)\}\}/gu, (_, key: string) => values[key] ?? "");
