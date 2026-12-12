import { getRouteApi, useLocation } from "@tanstack/react-router";
import { lazy, Suspense, type ReactNode } from "react";
import { useGuide } from "../seo/page-atoms.ts";
import { SeoArticle } from "../seo/SeoArticle.tsx";
import { PAGE_GUTTER } from "../ui/classes.ts";
import { useHydrated } from "../ui/hydrated.ts";
import { RegionPending, RegionFrame } from "../ui/RegionPending.tsx";
import { loadMap } from "../ui/prepare.ts";

const regionApi = getRouteApi("/$region");

const LazyRegion = lazy(async () => {
  const [region] = await loadMap();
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
        <Suspense fallback={<RegionPending />}>
          <LazyRegion />
        </Suspense>
      ) : guide?.body === undefined ? null : (
        <RegionFrame name={guide.body.heading} />
      )}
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
