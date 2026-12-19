import type { SeoPage } from "../src/seo/page-data.ts";
import { pageText } from "./lastmod.ts";

// About as many words as a short paragraph: below it an item page says little more than its name,
// so it stays out of the index (docs/seo-audit-2026-12-18.md, F2).
export const THIN_WORDS = 80;

const words = (text: string): number =>
  text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

// The words an entry's page says about the entry: its dialog's text without the trail and the links
// other pages repeat.
export function ownWords(page: SeoPage, entry: string): number {
  const body = page.body;
  const shared = [
    ...(body?.breadcrumbs ?? []).map((crumb) => crumb.text),
    ...(body?.sections ?? []).flatMap((section) =>
      section.repeated === true ? [section.heading, ...section.links.map((link) => link.text)] : [],
    ),
  ];
  return words(pageText(entry)) - shared.reduce((total, text) => total + words(text), 0);
}

export const unindexed = (page: SeoPage): SeoPage => ({
  ...page,
  head: { ...page.head, noindex: true, alternates: [] },
});

export function indexableAlternates(page: SeoPage, unlisted: ReadonlySet<string>): SeoPage {
  if (unlisted.has(page.path)) return unindexed(page);
  const alternates = page.head.alternates.filter((alt) => !unlisted.has(alt.path));
  return { ...page, head: { ...page.head, alternates } };
}
