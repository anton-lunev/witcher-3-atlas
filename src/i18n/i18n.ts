import i18next from "i18next";
import resourcesToBackend from "i18next-resources-to-backend";
import { initReactI18next } from "react-i18next";
import { defaultLocale, defaultNS } from "./settings.ts";

export const i18nReady: Promise<unknown> = i18next
  .use(initReactI18next)
  .use(resourcesToBackend((lng: string, ns: string) => import(`./locales/${lng}/${ns}.json`)))
  .init({
    lng: defaultLocale,
    fallbackLng: defaultLocale,
    ns: [defaultNS],
    defaultNS,
    interpolation: { escapeValue: false },
  });

export default i18next;
