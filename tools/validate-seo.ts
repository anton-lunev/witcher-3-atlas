import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Option, Predicate, Schema } from "effect";
import type { AtlasEntry } from "../src/data/schema.ts";
import { locales } from "../src/i18n/settings.ts";
import { EntryShard, HeadShard, TITLE_MAX, type SeoPage } from "../src/seo/page-data.ts";
import { FRAME_SLOTS } from "../src/seo/page-html.ts";
import { entryShardUrl, framesUrl, headShardUrl, siteUrl, slugsUrl } from "../src/seo/shards.ts";
import { localePath, parseEntityPath, publishedTypes, workerRoutes } from "../src/seo/site.ts";
import { FramesFile, SiteFile } from "../src/seo/worker.ts";
import { readJson } from "./read-json.ts";
import { h1Count, pageFile } from "./route-pages.ts";

// What tools/prerender.ts publishes: every hub and static entry a page of its own with one top
// heading, a title that fits, its canonical address and a share image that exists; the Worker's
// files; links that reach a page or a file; the sitemaps without the unindexed entries; the host's
// 404.
export function checkPublished(
  distDir: string,
  files: ReadonlyMap<string, number>,
  atlas: AtlasEntry,
): ReadonlyArray<string> {
  const problems: Array<string> = [];
  const read = (name: string): string | undefined => {
    if (!files.has(name)) {
      problems.push(`missing file: ${name}`);
      return undefined;
    }
    return readFileSync(join(distDir, name), "utf8");
  };
  const decode = <S extends Schema.ConstraintDecoder<unknown>>(
    name: string,
    schema: S,
  ): S["Type"] | undefined => {
    const text = read(name);
    if (text === undefined) return undefined;
    const value = Schema.decodeOption(Schema.fromJsonString(schema))(text);
    if (Option.isNone(value)) problems.push(`unreadable: ${name}`);
    return Option.getOrUndefined(value);
  };
  const published = decode(siteUrl(""), SiteFile);
  if (published === undefined) return problems;
  const { site, origin } = published;
  const types = publishedTypes(site);
  const languages = locales.filter((lang) => atlas.locales.some((each) => each.tag === lang));
  const hubUrls = new Set<string>();
  const scopes = new Map([["sitemap-hubs.xml", hubUrls]]);
  // Links are checked once every page is known.
  const links: Array<readonly [string, string]> = [];
  const pages = new Set<string>();
  const linksIn = (where: string, html: string) => {
    for (const [, href] of html.matchAll(/\shref="(\/(?!\/)[^"]*)"/gu))
      if (href !== undefined) links.push([where, href.replaceAll("&amp;", "&")]);
  };
  const checkTitle = (where: string, title: string) => {
    if (title.trim() === "") problems.push(`no title: ${where}`);
    // A long title drops the site's name (src/seo/build-pages.ts); a game name may still be longer.
    else if (title.length > TITLE_MAX && title.includes(" · "))
      problems.push(`title over ${TITLE_MAX} characters keeps the site's name: ${where}`);
  };
  const checkHead = (where: string, head: SeoPage["head"]) => {
    checkTitle(where, head.title);
    if (head.image !== undefined && !files.has(head.image))
      problems.push(`missing share image ${head.image}: ${where}`);
  };
  const checkPage = (path: string, entry: boolean) => {
    const name = pageFile(path);
    const html = read(name);
    if (html === undefined) return;
    pages.add(path);
    linksIn(name, html);
    const title = html.match(/<title>([^<]*)<\/title>/u)?.[1] ?? "";
    checkTitle(name, title.replaceAll(/&(?:#\d+|[a-z]+);/gu, "'"));
    for (const [, image] of html.matchAll(/<meta property="og:image" content="([^"]*)"/gu))
      if (
        image === undefined ||
        !image.startsWith(`${origin}/`) ||
        !files.has(image.slice(origin.length + 1))
      )
        problems.push(`missing share image ${image ?? ""}: ${name}`);
    if (h1Count(html) !== 1) problems.push(`not one top heading: ${name}`);
    if (!html.includes(`<link rel="canonical" href="${origin}${path}" />`))
      problems.push(`no canonical address: ${name}`);
    if (!html.includes('<meta name="atlas-site"')) problems.push(`no site meta: ${name}`);
    if (!html.includes("$_TSR")) problems.push(`no hydration data: ${name}`);
    if (entry && !html.includes('<div id="atlas-entry">')) problems.push(`no entry: ${name}`);
  };
  for (const lang of languages) {
    const hubs = [
      "/",
      "/about",
      ...atlas.regions.map((region) => `/${region.id}`),
      ...types.map((type) => `/${type}`),
    ];
    for (const hub of hubs) {
      const path = localePath(lang, hub, site);
      checkPage(path, false);
      hubUrls.add(origin + path);
    }
    for (const type of types) scopes.set(`sitemap-${lang}-${type}.xml`, new Set());
    const frames = decode(framesUrl("", lang), FramesFile);
    for (const [region, frame] of Object.entries(frames?.regions ?? {}))
      if (!frame.includes(FRAME_SLOTS.head) || !frame.includes(FRAME_SLOTS.entry))
        problems.push(`frame without slots: ${lang} ${region}`);
  }
  // Every static type's entry is a file; its shards name them all.
  const shards = [...files.keys()].filter((name) =>
    /^pages\/[a-z]{2}\/[a-z]+\/\d+\.json$/u.test(name),
  );
  if (shards.length === 0 && types.length > 0) problems.push("no entry shards");
  for (const name of shards) {
    const shard = decode(name, HeadShard);
    const parts = name.split("/");
    const lang = languages.find((each) => each === parts[1]);
    const type = types.find((each) => each === parts[2]);
    if (lang === undefined || type === undefined) {
      problems.push(`unexpected shard: ${name}`);
      continue;
    }
    let entries: EntryShard | undefined;
    let previousFile: string | undefined;
    for (const [slug, page] of Object.entries(shard ?? {})) {
      const file = entryShardUrl("", { lang, type, slug });
      if (file !== previousFile) entries = decode(file, EntryShard);
      previousFile = file;
      const record = entries?.[slug];
      if (typeof page === "string") {
        if (record !== page) problems.push(`missing alias: ${name} ${slug}`);
        continue;
      }
      const address = parseEntityPath(page.path, site);
      if (
        address === undefined ||
        address.slug !== slug ||
        headShardUrl("", address) !== name ||
        !types.includes(address.type)
      ) {
        problems.push(`entry in wrong shard: ${name} ${page.path}`);
        continue;
      }
      pages.add(page.path);
      checkHead(page.path, page.head);
      if (page.head.noindex !== true)
        scopes.get(`sitemap-${address.lang}-${address.type}.xml`)?.add(origin + page.path);
      if (site.staticTypes.includes(address.type)) checkPage(page.path, true);
      if (
        typeof record !== "object" ||
        record.page.path !== page.path ||
        h1Count(record.entry) !== 1
      )
        problems.push(`missing or invalid entry: ${page.path}`);
      else linksIn(page.path, record.entry);
    }
  }
  read(slugsUrl(""));
  for (const [where, href] of links) {
    const path = decodeURIComponent(href.split(/[?#]/u)[0] ?? "");
    if (!pages.has(path) && !files.has(path.slice(1)))
      problems.push(`link to nothing: ${where} → ${href}`);
  }
  const checkMap = (name: string, expected: Set<string>) => {
    const xml = read(name);
    if (xml === undefined) return;
    for (const [, url] of xml.matchAll(/<loc>([^<]+)<\/loc>/gu)) {
      if (url !== undefined && !expected.delete(url))
        problems.push(`unexpected or duplicate URL in ${name}: ${url}`);
    }
    for (const url of expected) problems.push(`missing URL in ${name}: ${url}`);
  };
  checkMap("sitemap.xml", new Set([...scopes.keys()].map((name) => `${origin}/${name}`)));
  for (const [name, urls] of scopes) checkMap(name, urls);
  const robots = read("robots.txt");
  if (robots !== undefined) {
    const maps = [...robots.matchAll(/^\s*sitemap:[ \t]*(\S*)/gimu)];
    if (maps.length === 0 || maps.some(([, url]) => url !== `${origin}/sitemap.xml`))
      problems.push(`robots.txt: expected Sitemap: ${origin}/sitemap.xml`);
  }
  const notFound = read("404.html");
  if (notFound !== undefined && !notFound.includes('<meta name="robots" content="noindex" />'))
    problems.push("404.html is indexable");
  return problems;
}

// The Wrangler configuration must run the Worker first for exactly the build's Worker types.
export function checkWorkerRoutes(distDir: string, configFile: string): string | undefined {
  const published = Schema.decodeUnknownOption(SiteFile)(readJson(join(distDir, siteUrl(""))));
  if (Option.isNone(published)) return `unreadable: ${siteUrl("")}`;
  const { site } = published.value;
  const languages = locales.filter((lang) => existsSync(join(distDir, framesUrl("", lang))));
  const expected = workerRoutes(site, languages);
  const config = readJson(configFile);
  const assets = Predicate.isObject(config) ? config["assets"] : undefined;
  const actual = Predicate.isObject(assets) ? assets["run_worker_first"] : undefined;
  const same =
    (expected.length === 0 && actual === undefined) ||
    (Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((route) => actual.includes(route)));
  return same
    ? undefined
    : `${configFile}: assets.run_worker_first must be ${JSON.stringify(expected)} for this build`;
}
