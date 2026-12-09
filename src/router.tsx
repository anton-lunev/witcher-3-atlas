import {
  createRootRoute,
  createRoute,
  createRouter,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { About } from "./routes/About.tsx";
import { Home } from "./routes/Home.tsx";
import { Region } from "./routes/Region.tsx";
import { NotFound, Pending, Root } from "./routes/Root.tsx";
import { parseRegionSearch, type RegionSearch } from "./state/url.ts";

export const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/about",
  component: About,
});

export const regionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$region",
  validateSearch: (input: Partial<RegionSearch> & SearchSchemaInput): RegionSearch =>
    parseRegionSearch(input),
  component: Region,
});

export const routeTree = rootRoute.addChildren([homeRoute, aboutRoute, regionRoute]);

export const createAppRouter = () => createRouter({ routeTree, defaultPendingComponent: Pending });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
