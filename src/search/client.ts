import i18next from "i18next";
import { useEffect, useState } from "react";
import { validatedSearchJson } from "../data/manifest.ts";
import type { RegionId } from "../data/schema.ts";
import { askWorker } from "../data/worker-request.ts";
import {
  matches,
  type Matches,
  type SearchData,
  type SearchIndex,
  type SearchRow,
} from "./types.ts";
export type SearchRequest =
  | {
      readonly action: "build";
      readonly data: Omit<SearchData, "file"> & { readonly file: SearchData["file"] | string };
      readonly resources: typeof i18next.store.data;
    }
  | {
      readonly action: "search" | "find";
      readonly text: string;
      readonly region?: RegionId | undefined;
    };

export interface BackgroundIndex {
  readonly file: SearchData["file"];
  readonly search: (text: string, region?: RegionId, signal?: AbortSignal) => Promise<Matches>;
  readonly find: (text: string, region?: RegionId) => Promise<SearchRow | undefined>;
  readonly warm: () => void;
}

export type BrowserIndex = SearchIndex | BackgroundIndex;

function background(data: SearchData, inline: () => SearchIndex): BackgroundIndex {
  let worker: Worker | undefined;
  let failed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = 0;
  const close = () => {
    worker?.terminate();
    worker = undefined;
  };
  const idle = () => {
    clearTimeout(timer);
    if (pending === 0) timer = setTimeout(close, 60000);
  };
  const warm = () => {
    if (worker !== undefined || failed) return;
    try {
      worker = new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = (event) => {
        event.preventDefault();
        failed = true;
        close();
      };
      worker.postMessage({
        action: "build",
        data: { ...data, file: validatedSearchJson(data.file) ?? data.file },
        resources: i18next.store.data,
      } satisfies SearchRequest);
      idle();
    } catch {
      failed = true;
      close();
    }
  };
  const request = async <A>(message: SearchRequest, fallback: () => A): Promise<A> => {
    warm();
    const target = worker;
    if (target === undefined) return fallback();
    pending++;
    clearTimeout(timer);
    try {
      return await askWorker<A>(target, message);
    } catch {
      return fallback();
    } finally {
      pending--;
      idle();
    }
  };
  let previous: Promise<Matches> | undefined;
  return {
    file: data.file,
    warm,
    search(text, region, signal) {
      // While the worker scores a broad prefix, skip superseded keystrokes in its queue.
      previous = Promise.resolve(previous).then(() =>
        !signal?.aborted
          ? request({ action: "search", text, region }, () => matches(inline(), text, region))
          : [],
      );
      return previous;
    },
    find: (text, region) =>
      request({ action: "find", text, region }, () => inline().find(text, region)),
  };
}

const clients = new WeakMap<SearchData["file"], { data: SearchData; index: BackgroundIndex }>();
export function browserIndex(
  data: SearchData,
  build: (data: SearchData) => SearchIndex,
): BrowserIndex {
  const { file, strings, legend, entry, language = i18next.language } = data;
  if (
    file.spots.length +
      file.items.length +
      file.cards.length +
      file.quests.length +
      (file.monsters?.length ?? 0) <
      512 ||
    typeof Worker === "undefined"
  )
    return build(data);
  const last = clients.get(file);
  if (
    last !== undefined &&
    last.data.strings === strings &&
    last.data.legend === legend &&
    last.data.entry === entry &&
    last.data.language === language
  )
    return last.index;
  const localized = { ...data, language };
  const index = background(localized, () => build(localized));
  clients.set(file, { data: localized, index });
  return index;
}

export function useMatches(
  index: BrowserIndex | undefined,
  query: string,
  region: RegionId | undefined,
): Matches | undefined {
  const [result, setResult] = useState<{
    index: BackgroundIndex;
    query: string;
    region: RegionId | undefined;
    rows: Matches;
  }>();
  useEffect(() => {
    if (index === undefined || !("warm" in index)) return;
    index.warm();
    if (query.trim() === "") return;
    const controller = new AbortController();
    void index.search(query, region, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setResult({ index, query, region, rows });
    });
    return () => controller.abort();
  }, [index, query, region]);
  if (index === undefined || query.trim() === "") return undefined;
  if (!("warm" in index)) return matches(index, query, region);
  return result?.index === index && result.query === query && result.region === region
    ? result.rows
    : undefined;
}
