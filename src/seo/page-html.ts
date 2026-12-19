// No browser, React or Node import: the prerender, the Worker and the app all write head tags with it.
import { SERVER_ENTRY_ID } from "./server-entry.ts";
import type { SeoPage } from "./page-data.ts";
import type { SiteConfig } from "./site.ts";

export const escapeHtml = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

// Builds without ATLAS_SITE_ORIGIN use it; `validate-dist --deploy` refuses it.
export const PLACEHOLDER_ORIGIN = "https://atlas.example";

export function siteOrigin(value: string): string {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href !== `${url.origin}/`
  ) {
    throw new Error("Expected an HTTP(S) site origin without credentials, path, query or fragment");
  }
  return url.origin;
}

// JSON inside a script element: no `</script>` or comment opener can close it early.
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value).replaceAll("<", "\\u003c");

// The body faces arrive with the HTML, so the text does not shift when they swap in (CLS).
export const fontLinks = (fonts: ReadonlyArray<string>): string =>
  fonts
    .map(
      (font) =>
        `<link rel="preload" href="/assets/${escapeHtml(font)}" as="font" type="font/woff2" crossorigin />`,
    )
    .join("\n    ");

export function headTags(page: Pick<SeoPage, "path" | "head">, origin: string): string {
  const { head } = page;
  const url = `${origin}${page.path}`;
  const image = head.image === undefined ? undefined : `${origin}/${head.image}`;
  return [
    `<title>${escapeHtml(head.title)}</title>`,
    `<meta name="description" content="${escapeHtml(head.description)}" />`,
    ...(head.noindex === true ? [`<meta name="robots" content="noindex" />`] : []),
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    ...head.alternates.map(
      (alt) =>
        `<link rel="alternate" hreflang="${escapeHtml(alt.lang)}" href="${escapeHtml(`${origin}${alt.path}`)}" />`,
    ),
    ...(head.alternates[0] === undefined
      ? []
      : [
          `<link rel="alternate" hreflang="x-default" href="${escapeHtml(`${origin}${head.alternates[0].path}`)}" />`,
        ]),
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escapeHtml(head.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(head.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:locale" content="${head.lang === "ru" ? "ru_RU" : "en_US"}" />`,
    ...(image === undefined ? [] : [`<meta property="og:image" content="${escapeHtml(image)}" />`]),
    ...(head.imageSize === undefined
      ? []
      : [
          `<meta property="og:image:width" content="${head.imageSize.width}" />`,
          `<meta property="og:image:height" content="${head.imageSize.height}" />`,
        ]),
    // An entry's icon or picture is too small for the large card.
    `<meta name="twitter:card" content="${head.imageSize === undefined ? "summary" : "summary_large_image"}" />`,
    ...head.jsonLd.map((data) => `<script type="application/ld+json">${scriptJson(data)}</script>`),
  ].join("\n    ");
}

// What the build published, for the app (src/seo/page-atoms.ts) and the Worker.
export const siteMeta = (site: SiteConfig, origin: string): string =>
  `<meta name="atlas-site" content="${escapeHtml(JSON.stringify(site))}" data-origin="${escapeHtml(origin)}" />`;

const ROOT = '<div id="root"></div>';

export function checkTemplate(template: string): void {
  if (!template.includes(ROOT) || !/<title>[^<]*<\/title>/u.test(template))
    throw new Error("Missing prerender template slot");
}

export interface DocumentParts {
  readonly lang: string;
  // The page's head tags, its title first, and the faces its text needs.
  readonly head: string;
  // React's markup for the app's root, and TanStack's dehydration scripts that hand it over.
  readonly root: string;
  readonly scripts: string;
  // An entry dialog's markup, outside the root: the app's own dialog replaces it.
  readonly entry?: string;
}

// Function replacers: game text may hold `$&` and the like, which a string replacement expands.
export function documentHtml(template: string, parts: DocumentParts): string {
  checkTemplate(template);
  return template
    .replace(/<html lang="[^"]*">/u, () => `<html lang="${escapeHtml(parts.lang)}">`)
    .replace(/<title>[^<]*<\/title>/u, () => parts.head)
    .replace(
      ROOT,
      () =>
        `<div id="root">${parts.root}</div>${
          parts.entry === undefined ? "" : `\n    <div id="${SERVER_ENTRY_ID}">${parts.entry}</div>`
        }\n    ${parts.scripts}`,
    );
}

// A Worker frame: one language's document behind an open entry, with slots for the entry's head
// and dialog.
export const FRAME_SLOTS = { head: "<!--atlas-head-->", entry: "<!--atlas-entry-->" } as const;

export function fillFrame(
  frame: string,
  slots: { readonly head: string; readonly entry: string },
): string {
  return frame
    .replace(FRAME_SLOTS.head, () => slots.head)
    .replace(FRAME_SLOTS.entry, () => slots.entry);
}
