import { getRouteApi, useLocation } from "@tanstack/react-router";
import { lazy, Suspense, type ReactNode } from "react";
import { useGuide } from "../seo/page-atoms.ts";
import { SeoArticle } from "../seo/SeoArticle.tsx";
import { PAGE_GUTTER } from "../ui/classes.ts";
import { useHydrated } from "../ui/hydrated.ts";
import { loadPanelSheet } from "../ui/panel-sheet-loader.ts";

const regionApi = getRouteApi("/$region");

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
  const guide = useGuide(path, entity === undefined);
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
