import { defineConfig } from "i18next-cli";
import { defaultLocale, defaultNS, locales } from "./src/i18n/settings.ts";

export default defineConfig({
  locales: [...locales],
  extract: {
    input: ["src/**/*.{ts,tsx}"],
    output: "src/i18n/locales/{{language}}/{{namespace}}.json",
    defaultNS,
    primaryLanguage: defaultLocale,
    // Written by the shadcn CLI; the atlas passes its own text to these components.
    ignore: ["src/components/ui/**"],
  },
  types: {
    input: [`src/i18n/locales/${defaultLocale}/*.json`],
    output: "src/i18n/i18next.d.ts",
    resourcesFile: "src/i18n/resources.d.ts",
  },
  lint: { checkTranslationPlaceholders: "error" },
});
