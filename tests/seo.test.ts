import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { Schema } from "effect";
import sharp from "sharp";
import { RegionId, WorldViewFile } from "../src/data/schema.ts";
import { homePage, indexPage, itemPage, monsterPage, regionPage } from "../src/seo/build-pages.ts";
import {
  entityPages,
  entryRenderer,
  hubPages,
  loadInputs,
  renderFrame,
  renderHub,
  trackRequest,
} from "../src/seo/entry-server.tsx";
import type { EntryRecord } from "../src/seo/page-data.ts";
import {
  documentHtml,
  FRAME_SLOTS,
  fillFrame,
  headTags,
  siteOrigin,
} from "../src/seo/page-html.ts";
import { SHARDS, entryShardUrl, framesUrl, shardOf, siteUrl } from "../src/seo/shards.ts";
import {
  DEFAULT_SITE,
  ENTITY_TYPES,
  entityPath,
  parseEntityPath,
  siteConfig,
  splitLocale,
  type SiteConfig,
} from "../src/seo/site.ts";
import { EMPTY_BOOK, aliasesOf, assignSlugs, slugOf } from "../src/seo/slugs.ts";
import { createWorker, entityHtml, type FramesFile, type SiteFile } from "../src/seo/worker.ts";
import { runExtract } from "../tools/extract/run.ts";
import { writeShareImages } from "../tools/share-images.ts";
import { indexableAlternates, ownWords, THIN_WORDS, unindexed } from "../tools/thin-pages.ts";
import { checkPublished } from "../tools/validate-seo.ts";
import { emptyDir, fixtureGame, readJson } from "./extraction/helpers.ts";

const origin = "https://atlas.example";
const template =
  '<html lang="en"><head><title>Atlas</title></head><body><div id="root"></div></body></html>';
const PREFIXED: SiteConfig = { ...DEFAULT_SITE, englishPrefix: true };

test("distribution checks flag broken sitemap targets and missing Worker entries", async () => {
  const out = emptyDir();
  const atlas = await runExtract({ gameRoot: fixtureGame(), out, detailRegions: ["fixture-land"] });
  const files = new Map<string, number>();
  const put = (file: string, text: string) => {
    writeFileSync(join(out, file), text);
    files.set(file, text.length);
  };
  mkdirSync(join(out, "pages/en/items"), { recursive: true });
  put("pages/site.json", JSON.stringify({ site: DEFAULT_SITE, build: "test", origin }));
  put(
    "sitemap.xml",
    `<sitemapindex><sitemap><loc>${origin}/sitemap-hubs.xml</loc></sitemap></sitemapindex>`,
  );
  put("sitemap-hubs.xml", `<urlset><url><loc>${origin}/missing</loc></url></urlset>`);
  put("robots.txt", "User-agent: *\nSitemap: https://stale.example/sitemap.xml\n");
  const sword = record("/items/sword", "Sword");
  const long = "A very long item name that runs past the limit · The Witcher 3 Atlas";
  const axe = record("/items/axe", long);
  const thin = record("/items/thin", "Thin");
  const entries = {
    axe: {
      page: { ...axe.page, head: { ...axe.page.head, image: "og/missing.png" } },
      entry: `<div role="dialog"><h1>Axe</h1><a href="/items/sword?sel=a&amp;item=1">ok</a><a href="/nowhere">x</a></div>`,
    },
    thin: { ...thin, page: { ...thin.page, head: { ...thin.page.head, noindex: true } } },
  };
  const shard = `pages/en/items/${shardOf("sword", "items")}`;
  const others = `pages/en/items/${shardOf("axe", "items")}`;
  const thinShard = `pages/en/items/${shardOf("thin", "items")}`;
  const heads: Record<string, Record<string, unknown>> = {};
  for (const [file, slug, page, entry] of [
    [shard, "sword", sword.page, undefined],
    [others, "axe", entries.axe.page, entries.axe],
    [thinShard, "thin", entries.thin.page, entries.thin],
  ] as const) {
    heads[file] = { ...heads[file], [slug]: page };
    if (entry !== undefined)
      put(
        entryShardUrl("", { lang: "en", type: "items", slug }),
        JSON.stringify({ [slug]: entry }),
      );
  }
  for (const file of Object.keys(heads)) {
    put(`${file}.json`, JSON.stringify(heads[file]));
  }
  put("sitemap-en-items.xml", `<urlset><url><loc>${origin}/items/thin</loc></url></urlset>`);
  const problems = checkPublished(out, files, atlas).join("\n");
  expect(problems).toContain("sitemap-hubs.xml");
  expect(problems).toContain("robots.txt");
  expect(problems).toContain("missing or invalid entry: /items/sword");
  expect(problems).toContain("title over 60 characters keeps the site's name: /items/axe");
  expect(problems).toContain("missing share image og/missing.png: /items/axe");
  expect(problems).toContain("link to nothing: /items/axe → /nowhere");
  expect(problems).not.toContain("/items/sword?sel=a");
  // An unindexed entry stays out of its sitemap.
  expect(problems).toContain(
    `unexpected or duplicate URL in sitemap-en-items.xml: ${origin}/items/thin`,
  );
  expect(problems).toContain(`missing URL in sitemap-en-items.xml: ${origin}/items/axe`);
});

const frameOf = (root: string, scripts = ""): string =>
  documentHtml(template, {
    lang: "en",
    head: FRAME_SLOTS.head,
    root,
    scripts,
    entry: FRAME_SLOTS.entry,
  });

const pathOf = (url: URL | string | undefined): string | undefined =>
  url instanceof URL ? url.pathname + url.search : url;

test("origin normalization keeps canonical URLs on the intended host", () => {
  expect(siteOrigin(origin + "/")).toBe(origin);
  for (const suffix of ["/en", "?v=1", "#part"])
    expect(() => siteOrigin(origin + suffix)).toThrow();
  expect(() => siteOrigin("https://me@atlas.example")).toThrow();
});

test("game text stays literal in a document and in a frame's slots", () => {
  const html = documentHtml(template, {
    lang: "ru",
    head: "<title>$& $'</title>",
    root: "<p>$&</p>",
    scripts: "<script>1</script>",
    entry: "<div>$$</div>",
  });
  expect(html).toContain('<html lang="ru">');
  expect(html).toContain("<title>$& $'</title>");
  expect(html).toContain('<div id="root"><p>$&</p></div>');
  expect(html).toContain('<div id="atlas-entry"><div>$$</div></div>');
  expect(html.indexOf("atlas-entry")).toBeLessThan(html.indexOf("<script>1"));
  expect(() =>
    documentHtml("<html></html>", { lang: "en", head: "", root: "", scripts: "" }),
  ).toThrow();
  expect(fillFrame(frameOf(""), { head: "<title>$'</title>", entry: "$&" })).toContain(
    '<div id="atlas-entry">$&</div>',
  );
});

test("addresses name one language, and English is unprefixed unless the build says so", () => {
  expect(parseEntityPath("/bestiary/griffins", DEFAULT_SITE)).toEqual({
    lang: "en",
    type: "bestiary",
    slug: "griffins",
  });
  expect(parseEntityPath("/ru/items/aerondight", DEFAULT_SITE)).toEqual({
    lang: "ru",
    type: "items",
    slug: "aerondight",
  });
  for (const path of [
    "/en/bestiary/griffins",
    "/de/bestiary/griffins",
    "/bestiary",
    "/bestiary/Griffins",
    "/bestiary/a/b",
    "/bestiary/griffins/",
    "/velen-novigrad",
  ])
    expect(parseEntityPath(path, DEFAULT_SITE)).toBeUndefined();
  expect(parseEntityPath("/bestiary/griffins", PREFIXED)).toBeUndefined();
  expect(parseEntityPath("/en/bestiary/griffins", PREFIXED)?.lang).toBe("en");
  for (const path of ["/bestiary/griffins", "/ru/items/aerondight"]) {
    const address = parseEntityPath(path, DEFAULT_SITE);
    expect(address && entityPath(address, DEFAULT_SITE)).toBe(path);
  }
  expect(splitLocale("/ru", DEFAULT_SITE)).toEqual({ lang: "ru", path: "/" });
  expect(splitLocale("/ru/about/", DEFAULT_SITE)).toBeUndefined();
  expect(siteConfig({})).toEqual(DEFAULT_SITE);
  expect(
    siteConfig({
      ATLAS_EN_PREFIX: "1",
      ATLAS_STATIC_TYPES: "bestiary,items",
      ATLAS_WORKER_TYPES: "",
    }),
  ).toEqual({ englishPrefix: true, staticTypes: ["bestiary", "items"], workerTypes: [] });
  expect(() => siteConfig({ ATLAS_STATIC_TYPES: "quests" })).toThrow();
  expect(() => siteConfig({ ATLAS_STATIC_TYPES: "items" })).toThrow();
  for (const type of ENTITY_TYPES) {
    const shard = shardOf("griffins", type);
    expect(shard).toBeGreaterThanOrEqual(0);
    expect(shard).toBeLessThan(SHARDS[type]);
  }
  // FNV-1a of "griffins": the Worker, the build and the browser must agree on it.
  expect(shardOf("griffins", "items")).toBe(0xdbecf25d % SHARDS.items);
});

test("the router sees a region with the entry open, and the address bar the entry's own path", async () => {
  // Give the fallback check its own session without resetting the prerenderer's lazy imports.
  const { siteRewrite } = await vi.importActual<typeof import("../src/seo/site-rewrite.ts")>(
    `../src/seo/site-rewrite.ts?session=${crypto.randomUUID()}`,
  );
  let lang: "en" | "ru" = "en";
  const rewrite = siteRewrite(
    DEFAULT_SITE,
    "velen-novigrad",
    () => lang,
    (named) => {
      lang = named;
    },
  );
  const input = (path: string) => rewrite.input?.({ url: new URL(origin + path) }) ?? undefined;
  const output = (path: string) => rewrite.output?.({ url: new URL(origin + path) }) ?? undefined;
  expect(pathOf(input("/ru/bestiary/griffins"))).toBe("/velen-novigrad?entity=bestiary%2Fgriffins");
  expect(lang).toBe("ru");
  expect(pathOf(input("/ru/skellige?entity=bestiary/griffins&x=1"))).toBe(
    "/skellige?entity=bestiary/griffins&x=1",
  );
  expect(pathOf(input("/ru/about?entity=bestiary/griffins"))).toBe("/about");
  // An entry the session has not seen opens over the region last shown.
  expect(pathOf(input("/ru/items/aerondight"))).toBe("/skellige?entity=items%2Faerondight");
  expect(input("/en/about")).toBeUndefined();
  expect(pathOf(output("/skellige?entity=items/aerondight&x=1"))).toBe("/ru/items/aerondight");
  lang = "en";
  expect(pathOf(output("/about"))).toBe("/about");
});

test("slugs stay with their entries, and a rename keeps the old slug as a redirect", () => {
  expect(slugOf("  Vélite’s Wolves! ")).toBe("velites-wolves");
  const first = assignSlugs([
    { id: "B", name: "Wolf" },
    { id: "A", name: "Wolf" },
    { id: "C", name: "Index" },
    { id: "D", name: "" },
  ]);
  expect(first).toEqual({
    A: { slug: "wolf" },
    B: { slug: "wolf-b" },
    C: { slug: "index-c" },
    D: { slug: "d" },
  });
  expect(
    assignSlugs([
      { id: "A", name: "Wolf" },
      { id: "D", name: "" },
      { id: "C", name: "Index" },
      { id: "B", name: "Wolf" },
    ]),
  ).toEqual(first);
  const renamed = assignSlugs(
    [
      { id: "A", name: "Dire Wolf" },
      { id: "B", name: "Wolf" },
      { id: "E", name: "Wolf" },
    ],
    first,
  );
  expect(renamed["A"]).toEqual({ slug: "dire-wolf", aliases: ["wolf"] });
  expect([...aliasesOf(renamed, new Map([["A", "dire-wolf"]]))]).toEqual([["wolf", "dire-wolf"]]);
  expect([...aliasesOf(renamed, new Map([["B", "wolf-b"]]))]).toEqual([]);
  // The old slug is never given away: not to the other entry of that name, nor to a new one.
  expect(renamed["B"]).toEqual({ slug: "wolf-b" });
  expect(renamed["E"]).toEqual({ slug: "wolf-e" });
  // A removed entry keeps its slug reserved.
  expect(renamed["C"]).toEqual({ slug: "index-c" });
  expect(assignSlugs([{ id: "A", name: "Dire Wolf" }], renamed)).toEqual(renamed);
  expect(assignSlugs([{ id: "A", name: "Wolf" }], renamed)["A"]).toEqual({
    slug: "wolf",
    aliases: ["dire-wolf"],
  });
  // A new entry whose ID sorts first and whose name gives the same slug does not take the
  // published one: the old link still opens its own entry.
  const added = assignSlugs(
    [
      { id: "0", name: "Wolf" },
      { id: "A", name: "Wolf" },
      { id: "B", name: "Wolf" },
    ],
    first,
  );
  expect(added["A"]).toEqual({ slug: "wolf" });
  expect(added["B"]).toEqual({ slug: "wolf-b" });
  expect(added["0"]).toEqual({ slug: "wolf-0" });
});

test("a name without URL words takes the entry's tag before its ID", () => {
  expect(
    assignSlugs([
      { id: "G1", name: "", fallback: "Ghoul_Tag" },
      { id: "G2", name: "Гуль", fallback: "alghoul" },
      { id: "G3", name: "", fallback: "" },
    ]),
  ).toEqual({ G1: { slug: "ghoul-tag" }, G2: { slug: "alghoul" }, G3: { slug: "g3" } });
});

const record = (path: string, title: string): EntryRecord => ({
  page: {
    path,
    map: "skellige",
    head: {
      title,
      description: title,
      lang: "en",
      alternates: [{ lang: "en", path }],
      jsonLd: [{ title }],
    },
  },
  entry: `<div role="dialog"><h1>${title}</h1></div>`,
});

test("a failed Worker read still waits for its concurrent sibling", async () => {
  const site: SiteFile = { build: "v1", origin, site: DEFAULT_SITE };
  vi.stubGlobal("caches", { open: async () => ({ match: async () => undefined }) });
  try {
    for (const failed of ["frame", "shard"]) {
      let release = () => {};
      const pending = new Promise<Response>((resolve) => {
        release = () => resolve(new Response(null, { status: 503 }));
      });
      const fetch = vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname;
        if (path === siteUrl("/")) return Response.json(site);
        if ((path === framesUrl("/", "en") ? "frame" : "shard") === failed)
          throw new Error("Unavailable");
        return pending;
      });
      const done = vi.fn();
      const response = createWorker()
        .fetch(new Request(origin + "/items/sword"), { ASSETS: { fetch } }, { waitUntil: vi.fn() })
        .then(done);
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
      expect(done).not.toHaveBeenCalled();
      release();
      await response;
      expect(done).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }));
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test("the Worker answers entries, renamed and unknown ones, and keeps a page per build", async () => {
  const title = 'A "$&" </script><script>alert(1)</script>';
  const frame = frameOf("<main></main>");
  const frames: FramesFile = {
    lang: "en",
    regions: { skellige: frame },
    fallback: frame,
    notFound: "<p>Missing</p>",
  };
  const site: SiteFile = { build: "v1", origin, site: DEFAULT_SITE };
  const sword = { lang: "en", type: "items", slug: "sword" } as const;
  const files = new Map<string, unknown>([
    [siteUrl("/"), site],
    [framesUrl("/", "en"), frames],
    [entryShardUrl("/", sword), { sword: record("/items/sword", title) }],
    [entryShardUrl("/", { ...sword, slug: "old-sword" }), { "old-sword": "sword" }],
  ]);
  const fetch = vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    return files.has(path)
      ? Response.json(files.get(path))
      : new Response("asset", { status: path.endsWith(".json") ? 404 : 200 });
  });
  const cache = new Map<string, Response>();
  const put = vi.fn(async (key: Request, response: Response) => {
    cache.set(key.url, response);
  });
  vi.stubGlobal("caches", {
    open: async () => ({ match: async (key: Request) => cache.get(key.url)?.clone(), put }),
  });
  const worker = createWorker();
  const get = async (url: string, method = "GET", handler = worker) => {
    const waiting: Array<Promise<unknown>> = [];
    const response = await handler.fetch(
      new Request(origin + url, { method }),
      { ASSETS: { fetch } },
      { waitUntil: (promise) => void waiting.push(promise) },
    );
    await Promise.all(waiting);
    return response;
  };
  try {
    fetch.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await get("/items/sword")).status).toBe(429);
    fetch.mockResolvedValueOnce(new Response("<html>Unavailable</html>"));
    expect((await get("/items/sword")).status).toBe(503);
    fetch.mockRejectedValueOnce(new Error("Unavailable"));
    expect((await get("/items/sword")).status).toBe(503);
    expect(await (await get("/about")).text()).toBe("asset");
    const renamed = await get("/items/old-sword?q=1");
    expect(renamed.status).toBe(301);
    expect(renamed.headers.get("cache-control")).toContain("must-revalidate");
    expect(renamed.headers.get("location")).toBe(`${origin}/items/sword?q=1`);
    const slash = await get("/items/sword/");
    expect(slash.status).toBe(301);
    expect(slash.headers.get("location")).toBe(`${origin}/items/sword`);
    const missing = await get("/items/constructor");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("x-robots-tag")).toBe("noindex");
    expect(await missing.text()).toBe("<p>Missing</p>");
    expect((await get("/items/missing", "HEAD")).body).toBeNull();
    expect(put).not.toHaveBeenCalled();
    const response = await get("/items/sword?q=%0D%0AX-Test:1");
    expect(response.headers.has("x-test")).toBe(false);
    const html = await response.text();
    expect(html).toContain("A &quot;$&amp;&quot; &lt;/script&gt;");
    expect(html).toContain(`<link rel="canonical" href="${origin}/items/sword" />`);
    expect(html.match(/<h1\b/gu)).toHaveLength(1);
    expect(html).toBe(entityHtml(frames, origin, record("/items/sword", title)));
    expect(cache.get(`${origin}/items/sword?build=v1`)?.headers.get("cache-control")).toContain(
      "max-age=86400",
    );
    const hit = await get("/items/sword");
    expect(await hit.text()).toBe(html);
    const head = await get("/items/sword", "HEAD");
    for (const cached of [hit, head]) {
      expect(cached.status).toBe(200);
      expect(cached.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(cached.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
      expect(cached.headers.has("x-robots-tag")).toBe(false);
    }
    expect(head.body).toBeNull();
    let disconnect: () => void = () => {
      throw new Error("stream not started");
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("first"));
        disconnect = () => controller.error(new Error("cache disconnected"));
      },
    });
    cache.set(`${origin}/items/sword?build=v1`, new Response(stream));
    const reader = (await get("/items/sword")).body!.getReader();
    expect(await reader.read()).toEqual({ done: false, value: new TextEncoder().encode("first") });
    disconnect();
    await expect(reader.read()).rejects.toThrow("cache disconnected");
    expect(put).toHaveBeenCalledOnce();
    // English under /en: an old unprefixed address moves to its English page.
    files.set(siteUrl("/"), { ...site, site: PREFIXED });
    const moved = await get("/skellige?x=1", "GET", createWorker());
    expect(moved.headers.get("location")).toBe(`${origin}/en/skellige?x=1`);
    for (const path of ["/de/items/bad", "/items/%zz", "/missing.js", "/missing"]) {
      expect(await (await get(path, "GET", createWorker())).text(), path).toBe("asset");
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("prerendered pages", () => {
  const out = emptyDir();
  const read = (path: string): unknown => readJson(join(out, path));

  beforeAll(async () => {
    await runExtract({ gameRoot: fixtureGame(), out, detailRegions: ["fixture-land"] });
  }, 30_000);

  beforeEach(() => {
    vi.stubGlobal("fetch", (input: string) => {
      const path = join(out, decodeURIComponent(input.split("?")[0] ?? ""));
      const response = existsSync(path)
        ? new Response(readFileSync(path))
        : new Response(null, { status: 404 });
      return trackRequest(Promise.resolve(response));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("fixture hubs, frames and entries render as the app renders them", async () => {
    const { inputs, book } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    for (const entry of inputs.bestiary.entries) expect(book.bestiary[entry.id]).toBeDefined();
    const hubs = hubPages(inputs, read);
    const paths = hubs.map((hub) => hub.page.path);
    for (const path of ["/", "/about", "/fixture-land", "/bestiary", "/items", "/ru"])
      expect(paths).toContain(path);
    for (const hub of hubs) {
      const { root, scripts } = await renderHub(hub, DEFAULT_SITE);
      expect(root.match(/<h1\b/gu), hub.page.path).toHaveLength(1);
      expect(scripts).toContain("$_TSR");
    }
    const guide = hubs.find((hub) => hub.page.path === "/fixture-land");
    expect(guide?.seed.region).toBe("fixture-land");
    for (const hub of hubs.filter((each) => each.seed.region !== undefined)) {
      const { root } = await renderHub(hub, DEFAULT_SITE);
      const name = hub.seed.regionName ?? "";
      expect(name).not.toBe("");
      const picker = root.match(/<button\b[^>]*aria-haspopup="menu"[^>]*>(.*?)<\/button>/u);
      expect(picker?.[1]?.replaceAll(/<[^>]+>/gu, ""), hub.page.path).toBe(name);
      expect(root).not.toContain("<canvas");
      const fallback = root.match(/<noscript>(.*?)<\/noscript>/su)?.[1];
      expect(fallback, hub.page.path).toContain("<h1");
      if (hub === guide) expect(fallback).toContain('href="/bestiary/fixture-wolf"');
    }
    expect(guide?.page.body?.sections.flatMap((section) => section.links)).toContainEqual({
      href: "/bestiary/fixture-wolf",
      text: "Fixture Wolf",
    });
    const frame = await renderFrame("en", "fixture-land", DEFAULT_SITE);
    expect(frame.root).not.toMatch(/<h1\b/u);
    const shell = frameOf(frame.root, frame.scripts);
    const frames: FramesFile = {
      lang: "en",
      regions: { "fixture-land": shell },
      fallback: shell,
      notFound: "",
    };
    const english = entityPages(inputs).filter((page) => page.head.lang === "en");
    expect(english.map((page) => page.path)).toContain("/bestiary/fixture-wolf");
    const renderer = await entryRenderer("en", DEFAULT_SITE, inputs.slugs);
    try {
      for (const page of english) {
        const entry = await renderer.render(page);
        expect(entry).toContain('role="dialog"');
        if (page.path === "/bestiary/fixture-wolf") expect(entry).toContain("Fixture Wolf");
        const heading = entry.match(/<h1\b[^>]*>(.*?)<\/h1>/u)?.[1]?.replaceAll(/<[^>]+>/gu, "");
        expect(heading, page.path).toContain(page.head.title.split(" – ")[0]);
        const html = entityHtml(frames, origin, { page, entry });
        if (page.path === "/bestiary/fixture-bat") {
          expect(html.split("</head>")[0]).toContain('rel="preload" as="image"');
          expect(html.match(/rel="preload" as="image"/gu)).toHaveLength(1);
        }
        expect(html.match(/<h1\b/gu), page.path).toHaveLength(1);
        expect(html).toContain(`<link rel="canonical" href="${origin}${page.path}" />`);
      }
    } finally {
      renderer.dispose();
    }
  });

  test("the home page names the map in its heading and title, and links every region and hub", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    const home = homePage(inputs, "en");
    expect(home.head.title).toContain("Witcher 3 Interactive Map");
    expect(home.head.description.length).toBeLessThanOrEqual(155);
    expect(home.head.description).not.toContain("…");
    expect(home.body?.heading).toContain("The Witcher 3 interactive map");
    const links = home.body?.sections.flatMap((section) => section.links) ?? [];
    for (const href of ["/fixture-land", "/bestiary", "/items", "/about"])
      expect(links.map((link) => link.href)).toContain(href);
    expect(links.every((link) => !link.href.includes("?"))).toBe(true);
    const website = home.head.jsonLd.find((data) => data["@type"] === "WebSite");
    expect(website).toMatchObject({ name: "The Witcher 3 Atlas", url: `${origin}/` });
    // The site has no address that searches, so no SearchAction is offered.
    expect(JSON.stringify(home.head.jsonLd)).not.toContain("SearchAction");
    const russian = homePage(inputs, "ru");
    expect(russian.path).toBe("/ru");
    expect(russian.body?.heading).toBe("Интерактивная карта «Ведьмак 3»");
    expect(russian.body?.sections.flatMap((section) => section.links)).toContainEqual(
      expect.objectContaining({ href: "/ru/fixture-land" }),
    );
    const hub = hubPages(inputs, read).find((each) => each.page.path === "/");
    if (hub === undefined) throw new Error("No home page");
    const { root } = await renderHub(hub, DEFAULT_SITE);
    expect(root.match(/<h1\b[^>]*>(.*?)<\/h1>/u)?.[1]).toBe("The Witcher 3 interactive map");
    expect(root).toContain('href="/fixture-land"');
    expect(root).toContain('href="/bestiary"');
    for (const section of home.body?.sections ?? [])
      if (section.text !== undefined && section.links.length === 0)
        expect(root).toContain(section.heading);
    const words = root
      .replaceAll(/<[^>]+>/gu, " ")
      .split(/\s+/u)
      .filter((word) => /\p{L}/u.test(word));
    // One fixture region; the real eight bring it to 300–600 words.
    expect(words.length).toBeGreaterThan(200);
  });

  test("entity pages carry a trail and links to their regions and related entries", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    const pages = entityPages(inputs);
    const wolf = pages.find((page) => page.path === "/bestiary/fixture-wolf");
    expect(wolf?.body?.breadcrumbs.map((crumb) => crumb.href)).toEqual([
      "/",
      "/bestiary",
      "/bestiary/fixture-wolf",
    ]);
    const links = (path: string) =>
      new Map(
        pages
          .find((page) => page.path === path)
          ?.body?.sections.map((section) => [
            section.heading,
            section.links.map((link) => link.href),
          ]),
      );
    expect(links("/bestiary/fixture-wolf").get("Regions")).toEqual(["/fixture-land"]);
    expect(links("/bestiary/fixture-wolf").get("Other Fixture Beasts")).toContain(
      "/bestiary/fixture-bat",
    );
    expect(links("/items/fixture-sword").get("Crafted from")).toEqual([
      "/items/diagram-fixture-sword",
    ]);
    expect(links("/items/diagram-fixture-sword").get("Crafts")).toEqual(["/items/fixture-sword"]);
    // Not again under related items.
    expect(links("/items/fixture-sword").get("Related items") ?? []).not.toContain(
      "/items/diagram-fixture-sword",
    );
    const region = hubPages(inputs, read).find((hub) => hub.page.path === "/fixture-land");
    expect(
      region?.page.body?.sections.find((section) => section.heading.startsWith("Relics"))?.links,
    ).toContainEqual({ href: "/items/fixture-sword", text: "Fixture Sword" });
    // The dialog's own markup shows the trail and the links as addresses a crawler follows.
    const renderer = await entryRenderer("en", DEFAULT_SITE, inputs.slugs);
    try {
      if (wolf === undefined) throw new Error("No wolf page");
      const html = await renderer.render(wolf);
      for (const href of ["/", "/bestiary", "/fixture-land", "/bestiary/fixture-bat"])
        expect(html).toContain(`href="${href}"`);
      expect(html).toContain('aria-current="page"');
      expect(html.match(/<h1\b/gu)).toHaveLength(1);
    } finally {
      renderer.dispose();
    }
  });

  test("region titles and headings use the names people search for", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    const velen = Schema.decodeSync(RegionId)("velen-novigrad");
    const renamed = {
      ...inputs,
      entry: { ...inputs.entry, regions: inputs.entry.regions.map((r) => ({ ...r, id: velen })) },
      search: { ...inputs.search, regions: inputs.search.regions.map(() => velen) },
    };
    const english = regionPage(renamed, velen, "en");
    expect(english.head.title).toBe("Velen and Novigrad Map – Witcher 3 Interactive Map");
    expect(english.body?.heading).toBe("Velen and Novigrad map");
    const russian = regionPage(renamed, velen, "ru");
    expect(russian.head.title).toBe("Велен и Новиград: карта – интерактивная карта Ведьмак 3");
    expect(russian.body?.heading).toBe("Велен и Новиград: карта");
    // A region without a search name keeps the game's name.
    const fixture = regionPage(inputs, inputs.entry.regions[0]!.id, "en");
    expect(fixture.body?.heading).toBe("Fixture Land map");
    expect(fixture.head.title).toBe("Fixture Land Map – Witcher 3 Interactive Map");
  });

  test("hubs share a large image of their map; entries keep the small card", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    const hubs = hubPages(inputs, read).map((hub) => hub.page);
    const imageOf = (path: string) => hubs.find((page) => page.path === path)?.head.image;
    expect(imageOf("/")).toBe("og/world.png");
    expect(imageOf("/ru/bestiary")).toBe("og/world.png");
    expect(imageOf("/fixture-land")).toBe("og/fixture-land.png");
    const head = headTags(
      hubs.find((page) => page.path === "/fixture-land")!,
      origin,
    );
    expect(head).toContain(`<meta property="og:image" content="${origin}/og/fixture-land.png" />`);
    expect(head).toContain('<meta property="og:image:width" content="1200" />');
    expect(head).toContain('<meta property="og:image:height" content="630" />');
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image" />');
    const wolf = entityPages(inputs).find((page) => page.path === "/bestiary/fixture-wolf")!;
    expect(headTags(wolf, origin)).toContain('<meta name="twitter:card" content="summary" />');

    const target = emptyDir();
    const world = Schema.decodeUnknownSync(WorldViewFile)(read(inputs.entry.worldView!));
    const images = new Set(hubs.flatMap((page) => page.head.image ?? []));
    await writeShareImages(out, target, inputs.entry, world, images);
    for (const image of images) {
      const { width, height, format } = await sharp(join(target, image)).metadata();
      expect({ image, width, height, format }).toEqual({
        image,
        width: 1200,
        height: 630,
        format: "png",
      });
    }
    // The fixture map's land, not only the fill behind missing tiles.
    const { channels } = await sharp(join(target, "og/fixture-land.png")).stats();
    expect(channels.some((channel) => channel.max - channel.min > 32)).toBe(true);
  });

  test("item and monster metadata match the dialog names and map counts", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    const root = inputs.search.items.find((item) => item.nameStringId === "9000700")!;
    const wolf = inputs.bestiary.entries[0]!;
    const data = {
      ...inputs,
      strings: {
        ...inputs.strings,
        en: {
          ...inputs.strings.en,
          strings: {
            ...inputs.strings.en.strings,
            [root.nameStringId]: "Fixture Root - untranslated",
            [wolf.nameStringId!]: " ",
          },
        },
      },
    };
    const page = itemPage(data, root, "en");
    expect.soft(page.head.title).not.toContain("untranslated");
    expect.soft(page.head.description).not.toContain(": .");
    expect.soft(page.head.description).toContain("3 places");
    expect.soft(monsterPage(data, wolf, "en").head.title).toContain("Unknown monster");
    const links = indexPage(data, "bestiary", "en").body?.sections.flatMap(
      (section) => section.links,
    );
    expect(links?.map((link) => link.text)).toContain("Unknown monster");
  });

  test("item pages name each place with a link to its pin, and thin ones leave the index", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, EMPTY_BOOK);
    const root = inputs.search.items.find((item) => item.nameStringId === "9000700")!;
    const page = itemPage(inputs, root, "en");
    const places = page.body?.sections.find(
      (section) => section.heading === "Where to find it in Fixture Land",
    );
    expect(places?.links.length).toBeGreaterThan(0);
    for (const link of places?.links ?? []) {
      const url = new URL(link.href, origin);
      expect(url.pathname).toBe("/fixture-land");
      expect(url.searchParams.get("sel")).toMatch(/^fixture-land\//u);
      expect(url.searchParams.get("item")).toBe("9000700");
      expect(link.text).toMatch(/^(?:Sold by|In|Picked from|May be in) /u);
    }
    expect(page.body?.intro).toEqual([page.head.description]);
    // Fallback names come in the page's language, whichever the interface last loaded.
    const russian = itemPage(inputs, root, "ru").body?.sections ?? [];
    for (const link of russian.flatMap((section) => section.links))
      if (link.href.includes("?")) expect(link.text).not.toMatch(/^(?:Sold|In|Picked|May) /u);

    const renderer = await entryRenderer("en", DEFAULT_SITE, inputs.slugs);
    try {
      const sword = entityPages(inputs).find((each) => each.path === "/items/fixture-sword")!;
      const entry = await renderer.render(sword);
      // The item's card, as its row's hover card shows it.
      expect(entry).toContain("Price");
      const words = ownWords(sword, entry);
      expect(words).toBeGreaterThan(0);
      expect(ownWords(sword, `${entry}${" word".repeat(THIN_WORDS)}`)).toBe(words + THIN_WORDS);
      const hidden = unindexed(sword);
      expect(headTags(hidden, origin)).toContain('<meta name="robots" content="noindex" />');
      expect(headTags(hidden, origin)).not.toContain("hreflang");
      expect(headTags(sword, origin)).not.toContain("noindex");
      const russian = entityPages(inputs).find((each) => each.path === "/ru/items/fixture-sword")!;
      const unlisted = new Set([sword.path]);
      expect(indexableAlternates(sword, unlisted)).toEqual(hidden);
      const indexed = indexableAlternates(russian, unlisted);
      expect(indexed.head.alternates).toEqual([{ lang: "ru", path: russian.path }]);
      expect(headTags(indexed, origin)).toContain(
        `hreflang="x-default" href="${origin}${russian.path}"`,
      );
    } finally {
      renderer.dispose();
    }
  });

  test("server dialogs use pinned slugs when removed entries still own the short names", async () => {
    const { inputs } = await loadInputs(read, origin, DEFAULT_SITE, {
      bestiary: { removed: { slug: "fixture-wolf" } },
      items: { removed: { slug: "fixture-sword" } },
    });
    const renderer = await entryRenderer("en", DEFAULT_SITE, inputs.slugs);
    try {
      for (const [prefix, name] of [
        ["/bestiary/fixture-wolf-", "Fixture Wolf"],
        ["/items/fixture-sword-", "Fixture Sword"],
      ] as const) {
        const page = entityPages(inputs).find((each) => each.path.startsWith(prefix));
        if (page === undefined) throw new Error(prefix);
        const html = await renderer.render(page);
        expect(html.match(/<h1\b[^>]*>(.*?)<\/h1>/u)?.[1]).toContain(name);
      }
    } finally {
      renderer.dispose();
    }
  });
});
