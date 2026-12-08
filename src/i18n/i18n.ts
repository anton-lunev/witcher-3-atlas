import i18next from "i18next";
import resourcesToBackend from "i18next-resources-to-backend";
import { initReactI18next } from "react-i18next";

export const i18nReady: Promise<unknown> = i18next
  .use(initReactI18next)
  .use(resourcesToBackend((lng: string, ns: string) => import(`./locales/${lng}/${ns}.json`)))
  .init({
    lng: "en",
    fallbackLng: "en",
    ns: ["ui"],
    defaultNS: "ui",
    interpolation: { escapeValue: false },
  });

export default i18next;
