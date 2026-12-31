import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Schema } from "effect";
import { RegionManifest, WorldViewFile } from "../src/data/schema.ts";
import type { Locale } from "../src/i18n/locales.ts";
import type { EntryRecord, EntryShard, HeadShard, SeoPage } from "../src/seo/page-data.ts";
import {
  checkTemplate,
  documentHtml,
  escapeHtml,
  FRAME_SLOTS,
  fontLinks,
  headTags,
  PLACEHOLDER_ORIGIN,
  siteMeta,
  siteOrigin,
} from "../src/seo/page-html.ts";
import { entryShardUrl, headShardUrl } from "../src/seo/shards.ts";
import {
  ENTITY_TYPES,
  entityPath,
  localePath,
  parseEntityPath,
  publishedTypes,
  siteConfig,
  type SiteConfig,
} from "../src/seo/site.ts";
import { aliasesOf, EMPTY_BOOK, SlugBook } from "../src/seo/slugs.ts";
import { entityHtml, type FramesFile, type SiteFile } from "../src/seo/worker.ts";
import { initialAssets, type InitialRoute, precache } from "./initial-assets.ts";
import { installAssets, manifestPath } from "./install-assets.ts";
import { serviceWorker } from "./service-worker.ts";
import { h1Count, pageFile, writeRoutePages } from "./route-pages.ts";
import { readJson } from "./read-json.ts";
import { shareSceneFiles } from "./scene/stage.ts";
import { writeShareImages } from "./share-images.ts";
import { lastmods, pageText, readLastmod } from "./lastmod.ts";
import { indexableAlternates, ownWords, THIN_WORDS } from "./thin-pages.ts";

// The server bundle's API (src/seo/entry-server.tsx), as built by `vite build --ssr`.
type ServerEntry = typeof import("../src/seo/entry-server.tsx");

function write(path: string, text: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

// A relative fetch reads the built files, as the browser would ask the host for them; the server
// bundle counts each, so a render knows when its data has arrived.
function serveFrom(dist: string, track: <T>(request: Promise<T>) => Promise<T>): void {
  globalThis.fetch = (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("/")) return Promise.reject(new Error("Prerender only reads local assets"));
    const path = join(dist, decodeURIComponent(url.split("?")[0] ?? ""));
    return track(
      Promise.resolve(
        existsSync(path) ? new Response(readFileSync(path)) : new Response(null, { status: 404 }),
      ),
    );
  };
}

const urlset = (
  origin: string,
  pages: ReadonlyArray<SeoPage>,
  dates: ReadonlyMap<string, string>,
): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pages
    .map((page) => {
      const alternates = page.head.alternates
        .map(
          (alt) =>
            `    <xhtml:link rel="alternate" hreflang="${alt.lang}" href="${escapeHtml(origin + alt.path)}" />`,
        )
        .join("\n");
      const date = dates.get(page.path);
      const lastmod = date === undefined ? "" : `    <lastmod>${date}</lastmod>\n`;
      return `  <url>\n    <loc>${escapeHtml(origin + page.path)}</loc>\n${lastmod}${alternates === "" ? "" : `${alternates}\n`}  </url>`;
    })
    .join("\n")}\n</urlset>\n`;

// The slug book: read, then written back with this extract's entries (src/seo/slugs.ts).
function readBook(path: string): SlugBook {
  if (!existsSync(path)) return EMPTY_BOOK;
  return Schema.decodeSync(Schema.fromJsonString(SlugBook))(readFileSync(path, "utf8"));
}

export interface PrerenderOptions {
  readonly dist: string;
  readonly ssr: string;
  readonly origin: string;
  readonly slugs: string;
  readonly lastmod: string;
  // The date a changed page takes, YYYY-MM-DD.
  readonly today: string;
  // Writes /<key>.txt, which proves the site's own IndexNow key (docs/release.md).
  readonly indexNowKey: string | undefined;
  readonly site: SiteConfig;
}

export async function prerender(options: PrerenderOptions): Promise<void> {
  const { dist, site } = options;
  const origin = siteOrigin(options.origin);
  const types = publishedTypes(site);
  // IndexNow's own rule for a key.
  if (options.indexNowKey !== undefined && !/^[A-Za-z0-9-]{8,128}$/u.test(options.indexNowKey))
    throw new Error("ATLAS_INDEXNOW_KEY takes 8 to 128 letters, digits or hyphens");
  const started = performance.now();
  process.env["NODE_ENV"] = "production";
  const server: ServerEntry = await import(pathToFileURL(resolve(options.ssr)).href);
  shareSceneFiles(dist);
  serveFrom(dist, server.trackRequest);
  const read = (path: string): unknown => readJson(join(dist, path));
  const { inputs, book } = await server.loadInputs(read, origin, site, readBook(options.slugs));
  write(options.slugs, `${JSON.stringify(book, null, 2)}\n`);
  const previous = readLastmod(options.lastmod);
  const dated = lastmods(previous, options.today);
  const maps = lastmods(previous, options.today);
  const dates = new Map<string, string>();

  const assets = readdirSync(join(dist, "assets")).toSorted();
  const faces = (script: string) =>
    assets.filter((file) =>
      new RegExp(`^sofia-sans-condensed-${script}-wght-normal-.*\\.woff2$`, "u").test(file),
    );
  // A language's own script arrives with its page too, or its text reflows when the face swaps in.
  const fontsOf = (lang: Locale) =>
    fontLinks(lang === "ru" ? [...faces("latin"), ...faces("cyrillic")] : faces("latin"));

  // Vite's page, kept outside both builds: a second run finds index.html prerendered.
  const kept = resolve("node_modules/.cache/atlas-prerender/shell.html");
  const built = readFileSync(join(dist, "index.html"), "utf8");
  if (built.includes('<div id="root"></div>')) write(kept, built);
  const shell = readFileSync(kept, "utf8");
  checkTemplate(shell);
  const template = shell.replace("</head>", () => `  ${siteMeta(site, origin)}\n  </head>`);
  // The page's styles and font come first; the app's files are found early but wait their turn.
  const LOW = 'fetchpriority="low" crossorigin';
  // Separate module scripts let the browser yield between evaluating shared chunks and hydration.
  const startup = [...template.matchAll(/<link rel="modulepreload" crossorigin href="([^"]+)">/gu)]
    .map(([, src]) => `<script type="module" ${LOW} src="${src}"></script>`)
    .join("\n    ");
  const main = template.match(/<script type="module"[^>]*><\/script>/u)?.[0];
  if (main === undefined) throw new Error("Missing app module");
  const appTemplate = template
    .replace(/<link rel="modulepreload" crossorigin href="[^"]+">\s*/gu, "")
    .replace(main, "");
  // Direct map visits can paint the prerendered header without another round trip.
  // Keep the shared sheet external on the thousands of pages that reuse a region frame.
  const mapTemplate = appTemplate.replace(
    /<link rel="stylesheet" crossorigin href="\/(assets\/[^/"\\]+\.css)">/gu,
    (_, file: string) => {
      const css = readFileSync(join(dist, file), "utf8");
      return `<style>${css.replace(/<\/style/giu, "<\\/style")}</style>`;
    },
  );

  const assetsFor = initialAssets(dist);
  const { apps, files } = await installAssets(site.englishPrefix);
  const localize = (html: string, lang: Locale) =>
    html
      .replace('href="/manifest.webmanifest"', () => `href="${manifestPath(lang)}"`)
      .replace(
        /name="apple-mobile-web-app-title" content="[^"]*"/u,
        () => `name="apple-mobile-web-app-title" content="${escapeHtml(apps[lang].short_name)}"`,
      );
  const routeTemplate = (
    route: InitialRoute,
    lang: Locale,
    region?: string,
    world?: WorldViewFile,
    directMap = false,
  ) => {
    const styles: Array<string> = [];
    const tags: Array<string> = [];
    // Vite applies the map-only sheet when the map module loads. The header doesn't use it.
    const styleLink = directMap ? 'rel="preload" as="style"' : 'rel="stylesheet"';
    for (const file of assetsFor(route, lang, false).extra) {
      if (file.endsWith(".css"))
        styles.push(`<link ${styleLink} crossorigin href="/${escapeHtml(file)}">`);
      else tags.push(`<link rel="modulepreload" ${LOW} href="/${escapeHtml(file)}">`);
    }
    const { entry } = inputs;
    const data = ["atlas.json", entry.uiElements];
    if (lang !== "en" || region !== undefined || route === "home")
      data.push(entry.locales.find((locale) => locale.tag === lang)?.strings);
    if (region !== undefined) {
      const path = entry.regions.find((item) => item.id === region)?.manifest;
      if (path === undefined) throw new Error(`Missing region ${region}`);
      const manifest = Schema.decodeUnknownSync(RegionManifest)(read(path));
      data.push(
        path,
        posix.join(posix.dirname(path), manifest.files.features),
        entry.legend,
        entry.pinSymbols,
      );
    }
    if (world !== undefined) data.push(entry.worldView);
    if (world?.hubs.some((hub) => entry.regions.some((item) => item.id === hub.region))) {
      data.push(entry.completion);
    }
    for (const path of data)
      if (path !== undefined)
        tags.push(`<link rel="preload" as="fetch" ${LOW} href="/${escapeHtml(path)}">`);
    const app = main.replace(" crossorigin", () => ` ${LOW}`);
    const links = [...styles, startup, app, ...tags].join("\n    ");
    return localize(directMap ? mapTemplate : appTemplate, lang).replace(
      "</head>",
      () => links + "\n  </head>",
    );
  };

  // Every page of the app is a file; English under /en leaves no unprefixed one.
  writeRoutePages(dist, { design: false });
  if (site.englishPrefix)
    for (const file of readdirSync(dist))
      if (file.endsWith(".html")) rmSync(join(dist, file), { force: true });
  for (const stale of ["pages", "og", "404.html", "_redirects", ...ENTITY_TYPES, "ru", "en"])
    rmSync(join(dist, stale), { recursive: true, force: true });
  for (const [path, data] of files) write(join(dist, path), data);
  // The build's id, for the Worker's edge copies: any change to what it serves retires them.
  const hash = createHash("sha256").update(origin).update(JSON.stringify(site));
  const emit = (path: string, text: string) => {
    hash.update(path).update(text);
    write(join(dist, path), text);
  };

  // Hubs: React's prerender, hydrated by the app, with their data beside them for in-app visits.
  const hubs = server.hubPages(inputs, read);
  for (const hub of hubs) {
    const { root, scripts } = await server.renderHub(hub, site);
    const kind = hub.page.body?.kind;
    const route =
      kind === undefined || kind === "entry"
        ? hub.seed.home === undefined
          ? "about"
          : "home"
        : kind;
    const hubTemplate = routeTemplate(
      route,
      hub.page.head.lang,
      hub.seed.region,
      hub.seed.home?.world,
      route === "region",
    );
    const html = documentHtml(hubTemplate, {
      lang: hub.page.head.lang,
      head: `${headTags(hub.page, origin)}\n    ${fontsOf(hub.page.head.lang)}`,
      root,
      scripts,
    });
    if (h1Count(html) !== 1) throw new Error(`${hub.page.path} has ${h1Count(html)} top headings`);
    emit(pageFile(hub.page.path), html);
    dates.set(hub.page.path, dated.stamp(hub.page.path, JSON.stringify(hub.page) + pageText(root)));
    emit(`pages${hub.page.path === "/" ? "/index" : hub.page.path}.json`, JSON.stringify(hub.page));
  }

  const { worldView } = inputs.entry;
  await writeShareImages(
    dist,
    dist,
    inputs.entry,
    worldView === undefined ? undefined : Schema.decodeUnknownSync(WorldViewFile)(read(worldView)),
    new Set(
      hubs.flatMap(({ page: { head } }) =>
        head.imageSize === undefined || head.image === undefined ? [] : [head.image],
      ),
    ),
  );

  // Each language's frames: the app behind an open entry, over each region's map.
  const notFound = new Map<Locale, string>();
  const frames = new Map<Locale, FramesFile>();
  for (const lang of inputs.languages) {
    const regions: Record<string, string> = {};
    for (const region of inputs.entry.regions) {
      const { root, scripts } = await server.renderFrame(lang, region.id, site);
      if (h1Count(root) !== 0) throw new Error(`The ${lang} frame of ${region.id} has a heading`);
      regions[region.id] = documentHtml(routeTemplate("region", lang, region.id), {
        lang,
        head: `${FRAME_SLOTS.head}\n    ${fontsOf(lang)}`,
        root,
        scripts,
        entry: FRAME_SLOTS.entry,
      });
    }
    const missing = await server.renderNotFound(lang, site);
    // A missing address must not boot the map, which would replace the error with a region.
    const page = documentHtml(
      localize(template, lang).replace(
        /(?:<script type="module"[^>]*><\/script>|<link rel="modulepreload"[^>]*>)\s*/gu,
        "",
      ),
      {
        lang,
        head: `<title>${escapeHtml(server.notFoundTitle(lang))}</title>\n    <meta name="robots" content="noindex" />\n    ${fontsOf(lang)}`,
        root: missing.root,
        scripts: "",
      },
    );
    notFound.set(lang, page);
    const fallback = inputs.entry.regions[0]?.id;
    frames.set(lang, {
      lang,
      regions,
      fallback: (fallback === undefined ? undefined : regions[fallback]) ?? "",
      notFound: page,
    });
  }

  // Entries: the app's own dialog, rendered per language once its data loads, by shard.
  const candidates = server.entityPages(inputs);
  const dialogs = new Map<string, string>();
  const redirects: Array<string> = [];
  const heads = new Map<string, Record<string, SeoPage | string>>();
  const entries = new Map<string, Record<string, EntryRecord | string>>();
  const put = <T>(
    shards: Map<string, Record<string, T | string>>,
    file: string,
    slug: string,
    value: T | string,
  ) => {
    const shard = shards.get(file) ?? {};
    if (Object.hasOwn(shard, slug)) throw new Error(`Duplicate entry ${file} ${slug}`);
    shard[slug] = value;
    shards.set(file, shard);
  };
  const statics: Array<{ readonly path: string; readonly record: EntryRecord }> = [];
  const unlisted = new Set<string>();
  const renderStarted = performance.now();
  for (const lang of inputs.languages) {
    const renderer = await server.entryRenderer(lang, site, inputs.slugs);
    try {
      for (const rendered of candidates) {
        const address = parseEntityPath(rendered.path, site);
        if (address === undefined) throw new Error(`Invalid entity path ${rendered.path}`);
        if (address.lang !== lang) continue;
        const entry = await renderer.render(rendered);
        if (address.type === "items" && ownWords(rendered, entry) < THIN_WORDS)
          unlisted.add(rendered.path);
        dialogs.set(rendered.path, entry);
      }
    } finally {
      renderer.dispose();
    }
    // A renamed entry's old slug answers with a redirect to its current one.
    for (const type of types)
      for (const [alias, slug] of aliasesOf(book[type], inputs.slugs[type])) {
        const address = { lang, type, slug: alias };
        put(heads, headShardUrl("", address), alias, slug);
        put(entries, entryShardUrl("", address), alias, slug);
        if (site.staticTypes.includes(type))
          redirects.push(
            `${entityPath({ lang, type, slug: alias }, site)} ${entityPath({ lang, type, slug }, site)} 301`,
          );
      }
  }
  // A translation can be thin in just one language. Finalize all heads after counting both.
  const entities = candidates.map((page) => indexableAlternates(page, unlisted));
  for (const page of entities) {
    const address = parseEntityPath(page.path, site);
    const entry = dialogs.get(page.path);
    if (address === undefined || entry === undefined) throw new Error(`Missing entry ${page.path}`);
    const record = { page, entry };
    dates.set(page.path, dated.stamp(page.path, JSON.stringify(page) + pageText(entry)));
    put(heads, headShardUrl("", address), address.slug, page);
    put(entries, entryShardUrl("", address), address.slug, record);
    if (site.staticTypes.includes(address.type)) statics.push({ path: page.path, record });
  }
  const renderMs = performance.now() - renderStarted;
  for (const [file, shard] of heads) emit(file, JSON.stringify(shard satisfies HeadShard));
  for (const [file, shard] of entries) emit(file, JSON.stringify(shard satisfies EntryShard));
  for (const [lang, file] of frames) emit(`pages/${lang}/frames.json`, JSON.stringify(file));
  // The app's links to entries, by type and ID.
  emit(
    "pages/slugs.json",
    JSON.stringify(
      Object.fromEntries(
        ENTITY_TYPES.map((type) => [
          type,
          types.includes(type) ? Object.fromEntries(inputs.slugs[type]) : {},
        ]),
      ),
    ),
  );
  const build = hash.digest("hex").slice(0, 12);
  write(join(dist, "sw.js"), serviceWorker(build, precache(dist, site.englishPrefix)));
  write(join(dist, "pages/site.json"), JSON.stringify({ build, origin, site } satisfies SiteFile));

  // The static types' entries, as the Worker would write them.
  for (const { path, record } of statics) {
    const address = parseEntityPath(path, site);
    const lang = address?.lang;
    const file = lang === undefined ? undefined : frames.get(lang);
    if (file === undefined) throw new Error(`No frames for ${path}`);
    write(join(dist, pageFile(path)), entityHtml(file, origin, record));
  }
  if (site.englishPrefix) {
    for (const hub of hubs)
      if (hub.page.head.lang === "en") {
        const old = hub.page.path.replace(/^\/en/u, "") || "/";
        redirects.push(`${old} ${hub.page.path} 301`);
      }
    for (const type of types) redirects.push(`/${type}/* /en/${type}/:splat 301`);
  }
  if (redirects.length > 0) write(join(dist, "_redirects"), `${redirects.join("\n")}\n`);
  // The host's answer to an address without a file or a Worker page.
  write(join(dist, "404.html"), notFound.get("en") ?? notFound.values().next().value ?? "");

  // A sitemap per scope: hubs, then each published type per language.
  const scopes: Array<readonly [string, ReadonlyArray<SeoPage>]> = [
    ["hubs", hubs.map((hub) => hub.page)],
  ];
  for (const lang of inputs.languages)
    for (const type of types)
      scopes.push([
        `${lang}-${type}`,
        entities.filter((page) => {
          const address = parseEntityPath(page.path, site);
          return address?.lang === lang && address.type === type && !unlisted.has(page.path);
        }),
      ]);
  const index = scopes.map(([name, pages]) => {
    const file = `sitemap-${name}.xml`;
    const xml = urlset(origin, pages, dates);
    write(join(dist, file), xml);
    const date = maps.stamp(file, xml);
    return `  <sitemap><loc>${escapeHtml(`${origin}/${file}`)}</loc><lastmod>${date}</lastmod></sitemap>`;
  });
  write(
    join(dist, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${index.join("\n")}\n</sitemapindex>\n`,
  );
  write(options.lastmod, `${JSON.stringify({ ...dated.book(), ...maps.book() }, null, 2)}\n`);
  // Beside the book, never in dist: the addresses an IndexNow ping names (docs/release.md).
  write(
    join(dirname(options.lastmod), "seo-changed.txt"),
    dated
      .changed()
      .map((path) => `${origin}${path}\n`)
      .join(""),
  );
  if (options.indexNowKey !== undefined)
    write(join(dist, `${options.indexNowKey}.txt`), options.indexNowKey);
  write(
    join(dist, "robots.txt"),
    // Nothing is blocked: a crawler renders pages with the same images and data a reader loads.
    `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`,
  );
  console.log(
    `${hubs.length} hubs, ${entities.length} entries (${statics.length} as files) in ${heads.size} head shards and ${entries.size} entry files, rendered in ${Math.round(renderMs / 1000)} s; build ${build}; ${Math.round((performance.now() - started) / 1000)} s in all`,
  );
  console.log(`${dated.changed().length} pages new or changed since the last build`);
  console.log(
    `${unlisted.size} item pages under ${THIN_WORDS} words of their own: noindex, not in the sitemap`,
  );
  console.log(
    `Published: ${localePath("en", "/", site)} English, ${types.join(", ") || "no"} entries`,
  );
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      dist: { type: "string", default: "dist" },
      ssr: { type: "string", default: "dist-ssr/entry-server.js" },
      origin: {
        type: "string",
        default: process.env["ATLAS_SITE_ORIGIN"] ?? PLACEHOLDER_ORIGIN,
      },
      // Git-ignored: slugs come from game names (SEO plan section 5).
      slugs: { type: "string", default: "seo-slugs.json" },
      lastmod: { type: "string", default: "seo-lastmod.json" },
    },
  });
  await prerender({
    dist: resolve(values.dist),
    ssr: values.ssr,
    origin: values.origin,
    slugs: resolve(values.slugs),
    lastmod: resolve(values.lastmod),
    today: new Date().toISOString().slice(0, 10),
    indexNowKey: process.env["ATLAS_INDEXNOW_KEY"] || undefined,
    site: siteConfig(process.env),
  });
}
