import { Option, Schema } from "effect";
import { locales } from "../i18n/settings.ts";
import { EntryShard, type EntryRecord } from "./page-data.ts";
import { fillFrame, headTags } from "./page-html.ts";
import { entryShardUrl, framesUrl, siteUrl } from "./shards.ts";
import {
  ENTITY_TYPES,
  entityPath,
  localePath,
  parseEntityPath,
  publishedTypes,
  splitLocale,
  type EntityAddress,
} from "./site.ts";

interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}
interface Env {
  readonly ASSETS: AssetFetcher;
}
interface WorkerContext {
  waitUntil(promise: Promise<unknown>): void;
}

const EntityTypes = Schema.Array(Schema.Literals(ENTITY_TYPES));

// What the build published (tools/prerender.ts): its id, origin and publication level.
export const SiteFile = Schema.Struct({
  build: Schema.String,
  origin: Schema.String,
  site: Schema.Struct({
    englishPrefix: Schema.Boolean,
    staticTypes: EntityTypes,
    workerTypes: EntityTypes,
  }),
});
export type SiteFile = typeof SiteFile.Type;

// One language's documents behind an open entry, by region, with the head and entry slots of
// src/seo/page-html.ts, and its not-found page.
export const FramesFile = Schema.Struct({
  lang: Schema.Literals(locales),
  regions: Schema.Record(Schema.String, Schema.String),
  fallback: Schema.String,
  notFound: Schema.String,
});
export type FramesFile = typeof FramesFile.Type;

// Decoded files stay for the isolate's life, bounded per kind; a failed read is not kept, and each
// request reads for itself rather than awaiting another request's I/O.
const MAX_FILES = 32;

class AssetFailure {
  readonly status: number;
  constructor(status: number) {
    this.status = status;
  }
}

function assetReader<S extends Schema.ConstraintDecoder<unknown>>(schema: S) {
  const decode = Schema.decodeUnknownOption(schema);
  const files = new Map<string, S["Type"]>();
  return async (env: Env, url: URL): Promise<S["Type"] | AssetFailure | undefined> => {
    if (files.has(url.pathname)) return files.get(url.pathname);
    const response = await env.ASSETS.fetch(new Request(url)).catch(() => undefined);
    if (response === undefined) return new AssetFailure(503);
    if (response.status === 404) return undefined;
    if (!response.ok) return new AssetFailure(response.status === 429 ? 429 : 503);
    const value = decode(await response.json().catch(() => undefined));
    if (Option.isNone(value)) return new AssetFailure(503);
    files.set(url.pathname, value.value);
    if (files.size > MAX_FILES) {
      const oldest = files.keys().next().value;
      if (oldest !== undefined) files.delete(oldest);
    }
    return value.value;
  };
}

const HTML = "text/html; charset=utf-8";
// A browser asks again each time: a page names the build's hashed scripts, gone after a deploy.
const REVALIDATE = "public, max-age=0, must-revalidate";

const failure = (status: number): Response =>
  new Response(null, { status, headers: { "cache-control": "no-store" } });

const permanent = (location: string): Response =>
  new Response(null, {
    status: 301,
    headers: { location, "cache-control": REVALIDATE },
  });

const html = (body: BodyInit | null, status: number, head: boolean): Response =>
  new Response(head ? null : body, {
    status,
    headers: {
      "content-type": HTML,
      "cache-control": REVALIDATE,
      ...(status === 404 ? { "x-robots-tag": "noindex" } : {}),
    },
  });

// An entry's page: the frame of the region behind it, with the entry's head and dialog.
export function entityHtml(frames: FramesFile, origin: string, record: EntryRecord): string {
  const frame =
    record.page.map !== undefined && Object.hasOwn(frames.regions, record.page.map)
      ? frames.regions[record.page.map]
      : undefined;
  // React puts the dialog's image hints at the front of its markup, after the map scripts.
  const hints = record.entry.match(/^(?:<link rel="preload" as="image"[^>]*>)+/u)?.[0] ?? "";
  return fillFrame(frame ?? frames.fallback, {
    head: headTags(record.page, origin) + hints,
    entry: record.entry.slice(hints.length),
  });
}

type Resolved =
  | { readonly kind: "assets" }
  | { readonly kind: "failure"; readonly status: number }
  | { readonly kind: "redirect"; readonly location: string }
  | { readonly kind: "missing"; readonly html: string }
  | { readonly kind: "cached"; readonly response: Response }
  | { readonly kind: "page"; readonly html: string; readonly key?: Request };

const CACHE = "entity-pages";

interface Readers {
  readonly site: ReturnType<typeof assetReader<typeof SiteFile>>;
  readonly frames: ReturnType<typeof assetReader<typeof FramesFile>>;
  readonly shard: ReturnType<typeof assetReader<typeof EntryShard>>;
}

async function resolve(read: Readers, env: Env, url: URL): Promise<Resolved> {
  const site = await read.site(env, new URL(siteUrl("/"), url));
  if (site instanceof AssetFailure) return { kind: "failure", status: site.status };
  if (site === undefined) return { kind: "assets" };
  // One trailing slash is the same page; the address without it is the page's own.
  const trimmed = url.pathname.length > 1 ? url.pathname.replace(/\/$/u, "") : url.pathname;
  // English moved under /en: an unprefixed address is its English page's old one.
  if (site.site.englishPrefix && splitLocale(trimmed, site.site) === undefined) {
    const path = localePath("en", trimmed, site.site);
    const address = parseEntityPath(path, site.site);
    const types = publishedTypes(site.site);
    if (
      trimmed === "/" ||
      trimmed === "/about" ||
      types.some((type) => trimmed === `/${type}`) ||
      (address !== undefined && types.includes(address.type))
    )
      return { kind: "redirect", location: path + url.search };
    if (/^\/[a-z0-9-]+$/u.test(trimmed)) {
      const frames = await read.frames(env, new URL(framesUrl("/", "en"), url));
      if (frames instanceof AssetFailure) return { kind: "failure", status: frames.status };
      if (frames !== undefined && Object.hasOwn(frames.regions, trimmed.slice(1)))
        return { kind: "redirect", location: path + url.search };
    }
    return { kind: "assets" };
  }
  // Only addresses without a file reach the Worker: every Worker type's entries, and a static
  // type's renamed or unknown ones.
  const address: EntityAddress | undefined = parseEntityPath(trimmed, site.site);
  if (address === undefined || !publishedTypes(site.site).includes(address.type))
    return { kind: "assets" };
  if (trimmed !== url.pathname) return { kind: "redirect", location: trimmed + url.search };
  // The edge keeps a built page per build; a deploy names a new build and misses it.
  const key = new Request(`${url.origin}${trimmed}?build=${encodeURIComponent(site.build)}`);
  const hit = await (await caches.open(CACHE)).match(key);
  if (hit !== undefined) return { kind: "cached", response: hit };
  const [frames, shard] = await Promise.all([
    read.frames(env, new URL(framesUrl("/", address.lang), url)),
    read.shard(env, new URL(entryShardUrl("/", address), url)),
  ]);
  if (frames instanceof AssetFailure) return { kind: "failure", status: frames.status };
  if (frames === undefined) return { kind: "assets" };
  if (shard instanceof AssetFailure) return { kind: "failure", status: shard.status };
  const record =
    shard !== undefined && Object.hasOwn(shard, address.slug) ? shard[address.slug] : undefined;
  if (record === undefined) return { kind: "missing", html: frames.notFound };
  // A renamed entry's old slug names the new one.
  if (typeof record === "string")
    return {
      kind: "redirect",
      location: entityPath({ ...address, slug: record }, site.site) + url.search,
    };
  return { kind: "page", html: entityHtml(frames, site.origin, record), key };
}

// One isolate's handler, with its own decoded files.
export const createWorker = () => {
  const read: Readers = {
    site: assetReader(SiteFile),
    frames: assetReader(FramesFile),
    shard: assetReader(EntryShard),
  };
  return {
    async fetch(request: Request, env: Env, context: WorkerContext): Promise<Response> {
      const head = request.method === "HEAD";
      if (!head && request.method !== "GET") return env.ASSETS.fetch(request);
      const url = new URL(request.url);
      const resolved = await resolve(read, env, url);
      switch (resolved.kind) {
        case "assets":
          return env.ASSETS.fetch(request);
        case "failure":
          return failure(resolved.status);
        case "redirect":
          return permanent(new URL(resolved.location, url).href);
        case "missing":
          return html(resolved.html, 404, head);
        case "cached":
          if (head) void resolved.response.body?.cancel().catch(() => undefined);
          return html(resolved.response.body, 200, head);
        case "page": {
          const { key } = resolved;
          if (key !== undefined)
            context.waitUntil(
              caches.open(CACHE).then((cache) =>
                cache.put(
                  key,
                  new Response(resolved.html, {
                    headers: { "content-type": HTML, "cache-control": "public, max-age=86400" },
                  }),
                ),
              ),
            );
          return html(resolved.html, 200, head);
        }
      }
    },
  };
};

export default createWorker();
