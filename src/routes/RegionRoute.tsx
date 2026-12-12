import { getRouteApi, useLocation } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePage, useGuide } from "../seo/page-atoms.ts";
import type { SeoPage } from "../seo/page-data.ts";
import { headTags } from "../seo/page-html.ts";
import { SeoArticle } from "../seo/SeoArticle.tsx";
import { PAGE_GUTTER } from "../ui/classes.ts";
import { useHydrated } from "../ui/hydrated.ts";
import { loadPanelSheet } from "../ui/panel-sheet-loader.ts";

const regionApi = getRouteApi("/$region");

// The tags a page's own head carries (src/seo/page-html.ts): a page the app opens in place gets
// its own, and leaves without them.
const PAGE_TAGS =
  'link[rel="canonical"],link[hreflang],meta[name="description"],meta[property^="og:"],meta[name^="twitter:"],script[type="application/ld+json"]';

// `ownTitle`: the page sets the document's title too; a region page retitles it with the selection.
export function usePageHead(page: SeoPage | undefined, ownTitle: boolean): void {
  const { t } = useTranslation();
  const app = t("app.title");
  useEffect(() => {
    if (page === undefined) return;
    const origin =
      document.querySelector<HTMLMetaElement>('meta[name="atlas-site"]')?.dataset["origin"] ??
      location.origin;
    const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical?.href !== origin + page.path) {
      for (const tag of document.head.querySelectorAll(PAGE_TAGS)) tag.remove();
      const template = document.createElement("template");
      template.innerHTML = headTags(page, origin);
      // The title is the document's own; region pages retitle it as the selection changes.
      template.content.querySelector("title")?.remove();
      document.head.append(template.content);
    }
    if (ownTitle) document.title = page.head.title;
    return () => {
      for (const tag of document.head.querySelectorAll(PAGE_TAGS)) tag.remove();
      if (ownTitle) document.title = app;
    };
  }, [page, app, ownTitle]);
}

const LazyRegion = lazy(async () => {
  const [region] = await Promise.all([
    import("./Region.tsx"),
    typeof matchMedia === "function" && matchMedia("(width < 64rem)").matches
      ? loadPanelSheet()
      : undefined,
  ]);
  return { default: region.Region };
});

// The region map, in the browser only (OpenLayers cannot render in Node). The prerender and the
// first browser render carry the region's guide as a page of its own: what a reader without
// JavaScript sees, hidden with it, where the left panel's Guide tab holds the same text.
export function RegionRoute(): ReactNode {
  const hydrated = useHydrated();
  const entity = regionApi.useSearch({ select: (search) => search.entity });
  const path = useLocation({ select: (location) => location.publicHref.split(/[?#]/u)[0] ?? "" });
  // An open entry is the page's subject: its head replaces the region's.
  const guide = useGuide(path, entity === undefined);
  const page = usePage(path, entity !== undefined);
  usePageHead(entity === undefined ? guide : page, entity !== undefined);
  return (
    <>
      {hydrated ? (
        <Suspense fallback={null}>
          <LazyRegion />
        </Suspense>
      ) : null}
      {hydrated || guide?.body === undefined ? null : (
        <div
          className={`${PAGE_GUTTER} flex justify-center pb-12 [@media(scripting:enabled)]:hidden`}
        >
          <SeoArticle body={guide.body} headingLevel={1} />
        </div>
      )}
    </>
  );
}
