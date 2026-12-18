import { getRouteApi, useLocation } from "@tanstack/react-router";
import { useDeferredValue, type ReactNode } from "react";
import { useGuide } from "../seo/page-atoms.ts";
import { SeoArticle } from "../seo/SeoArticle.tsx";
import { publicPath } from "../seo/site-rewrite.ts";
import { PAGE_GUTTER } from "../ui/classes.ts";
import { useHydrated } from "../ui/hydrated.ts";
import { RegionFrame } from "../ui/RegionPending.tsx";
import { loadMap } from "../ui/prepare.ts";

const regionApi = getRouteApi("/$region");

// Resolve the browser map with TanStack's route chunk so it needs no second suspension.
const [map] = import.meta.env.SSR ? [] : await loadMap();
const Region = map?.Region;

// The region map, in the browser only (OpenLayers cannot render in Node). The prerender and the
// first browser render carry the region's guide as a page of its own: what a reader without
// JavaScript sees, hidden with it, where the left panel's Guide tab holds the same text.
export function RegionRoute(): ReactNode {
  // Let React yield while mounting the map after the synchronous hydration update.
  const hydrated = useDeferredValue(useHydrated());
  const entity = regionApi.useSearch({ select: (search) => search.entity });
  const path = useLocation({ select: publicPath });
  const guide = useGuide(path, entity === undefined);
  return (
    <>
      {hydrated && Region !== undefined ? (
        <Region />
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
