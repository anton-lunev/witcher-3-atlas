import { getRouteApi, useLocation } from "@tanstack/react-router";
import { useDeferredValue, type ReactNode } from "react";
import { useGuide } from "../seo/page-atoms.ts";
import { publicPath } from "../seo/site-rewrite.ts";
import { PAGE_GUTTER } from "../ui/classes.ts";
import { useHydrated } from "../ui/hydrated.ts";
import { RegionShell } from "../ui/RegionShell.tsx";
import { useRegionParam } from "../state/url.ts";
import { loadMap } from "../ui/prepare.ts";

const regionApi = getRouteApi("/$region");

// Resolve the browser map with TanStack's route chunk so it needs no second suspension.
const [map] = import.meta.env.SSR ? [] : await loadMap();
const Region = map?.Region;
const Guide = import.meta.env.SSR ? (await import("../seo/SeoArticle.tsx")).SeoArticle : undefined;

// The Guide tab loads on demand. A noscript fallback keeps its links available without
// JavaScript and avoids hydrating hundreds of hidden controls just to unmount them.
export function RegionRoute(): ReactNode {
  // Let React yield while mounting the map after the synchronous hydration update.
  const hydrated = useDeferredValue(useHydrated());
  const id = useRegionParam();
  const entity = regionApi.useSearch({ select: (search) => search.entity });
  const path = useLocation({ select: publicPath });
  const guide = useGuide(path, entity === undefined);
  return (
    <>
      {hydrated && Region !== undefined ? (
        <Region />
      ) : guide?.body === undefined ? null : (
        <RegionShell id={id} />
      )}
      {hydrated || guide?.body === undefined ? null : (
        <noscript>
          {Guide ? (
            <div className={`${PAGE_GUTTER} flex justify-center pb-12`}>
              <Guide body={guide.body} headingLevel={1} />
            </div>
          ) : null}
        </noscript>
      )}
    </>
  );
}
