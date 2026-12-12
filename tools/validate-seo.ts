import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Option, Predicate, Schema } from "effect";
import type { AtlasEntry } from "../src/data/schema.ts";
import { locales } from "../src/i18n/settings.ts";
import { EntryShard, HeadShard } from "../src/seo/page-data.ts";
import { FRAME_SLOTS } from "../src/seo/page-html.ts";
import { framesUrl, headShardUrl, siteUrl, slugsUrl } from "../src/seo/shards.ts";
import { localePath, parseEntityPath, publishedTypes, workerRoutes } from "../src/seo/site.ts";
import { FramesFile, SiteFile } from "../src/seo/worker.ts";

// A hub's or a static entry's file, as tools/prerender.ts writes it.
const pageFile = (path: string): string => (path === "/" ? "index.html" : `${path.slice(1)}.html`);

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

// What tools/prerender.ts publishes: every hub and static entry a page of its own with one top
// heading and its canonical address, the Worker's files, the sitemaps and the host's 404.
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
  const languages = locales.filter((lang) => atlas.locales.some((each) => each.tag === lang));
  const hubUrls = new Set<string>();
  const scopes = new Map([["sitemap-hubs.xml", hubUrls]]);
  const checkPage = (path: string, entry: boolean) => {
    const name = pageFile(path);
    const html = read(name);
    if (html === undefined) return;
    if (count(html, /<h1\b/gu) !== 1) problems.push(`not one top heading: ${name}`);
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
      ...publishedTypes(site).map((type) => `/${type}`),
    ];
    for (const hub of hubs) {
      const path = localePath(lang, hub, site);
      checkPage(path, false);
      hubUrls.add(origin + path);
    }
    for (const type of publishedTypes(site)) scopes.set(`sitemap-${lang}-${type}.xml`, new Set());
    const frames = decode(framesUrl("", lang), FramesFile);
    for (const [region, frame] of Object.entries(frames?.regions ?? {}))
      if (!frame.includes(FRAME_SLOTS.head) || !frame.includes(FRAME_SLOTS.entry))
        problems.push(`frame without slots: ${lang} ${region}`);
  }
  // Every static type's entry is a file; its shards name them all.
  const shards = [...files.keys()].filter((name) =>
    /^pages\/[a-z]{2}\/[a-z]+\/\d+\.json$/u.test(name),
  );
  if (shards.length === 0 && publishedTypes(site).length > 0) problems.push("no entry shards");
  for (const name of shards) {
    const shard = decode(name, HeadShard);
    const entries = decode(name.replace(/\.json$/u, ".entries.json"), EntryShard);
    for (const [slug, page] of Object.entries(shard ?? {})) {
      const record = entries?.[slug];
      if (typeof page === "string" && record !== page)
        problems.push(`missing alias: ${name} ${slug}`);
      if (typeof page === "string") continue;
      const address = parseEntityPath(page.path, site);
      if (
        address === undefined ||
        address.slug !== slug ||
        headShardUrl("", address) !== name ||
        !publishedTypes(site).includes(address.type)
      ) {
        problems.push(`entry in wrong shard: ${name} ${page.path}`);
        continue;
      }
      scopes.get(`sitemap-${address.lang}-${address.type}.xml`)?.add(origin + page.path);
      if (site.staticTypes.includes(address.type)) checkPage(page.path, true);
      if (
        typeof record !== "object" ||
        record.page.path !== page.path ||
        count(record.entry, /<h1\b/gu) !== 1
      )
        problems.push(`missing or invalid entry: ${page.path}`);
    }
  }
  read(slugsUrl(""));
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
  read("robots.txt");
  const notFound = read("404.html");
  if (notFound !== undefined && !notFound.includes('<meta name="robots" content="noindex" />'))
    problems.push("404.html is indexable");
  return problems;
}

// The Wrangler configuration must run the Worker first for exactly the build's Worker types.
export function checkWorkerRoutes(distDir: string, configFile: string): string | undefined {
  const published = Schema.decodeUnknownOption(SiteFile)(
    JSON.parse(readFileSync(join(distDir, siteUrl("")), "utf8")),
  );
  if (Option.isNone(published)) return `unreadable: ${siteUrl("")}`;
  const { site } = published.value;
  const languages = locales.filter((lang) => existsSync(join(distDir, framesUrl("", lang))));
  const expected = workerRoutes(site, languages);
  const config: unknown = JSON.parse(readFileSync(configFile, "utf8"));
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
