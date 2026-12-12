import i18next from "i18next";
import resourcesToBackend from "i18next-resources-to-backend";
import { initReactI18next } from "react-i18next";
import { translationOptions } from "./settings.ts";

export const i18nReady: Promise<unknown> = i18next
  .use(initReactI18next)
  .use(resourcesToBackend((lng: string, ns: string) => import(`./locales/${lng}/${ns}.json`)))
  .init(translationOptions());

export default i18next;
