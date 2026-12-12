import i18next from "i18next";
import { defaultLocale, defaultNS } from "../i18n/settings.ts";
import { buildIndex } from "./index.ts";
import type { SearchRequest } from "./client.ts";
import { matches, type SearchIndex, type SearchData } from "./types.ts";

let index: SearchIndex | undefined;
self.onmessage = ({ data, ports }: MessageEvent<SearchRequest>) => {
  if (data.action === "build") {
    void i18next.init({
      lng: data.data.language ?? defaultLocale,
      fallbackLng: defaultLocale,
      ns: [defaultNS],
      defaultNS,
      interpolation: { escapeValue: false },
      resources: data.resources,
      initAsync: false,
    });
    const file: SearchData["file"] =
      typeof data.data.file === "string" ? JSON.parse(data.data.file) : data.data.file;
    index = buildIndex({ ...data.data, file });
    return;
  }
  if (index === undefined) throw new Error("Missing search index");
  ports[0]?.postMessage(
    data.action === "find"
      ? index.find(data.text, data.region)
      : matches(index, data.text, data.region),
  );
};
