import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { About } from "./routes/About.tsx";
import { Home } from "./routes/Home.tsx";
import { NotFound, Pending, Root } from "./routes/Root.tsx";

export const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/about",
  component: About,
});

export const routeTree = rootRoute.addChildren([homeRoute, aboutRoute]);

export const createAppRouter = () => createRouter({ routeTree, defaultPendingComponent: Pending });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
