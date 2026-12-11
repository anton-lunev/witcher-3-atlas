// The search box on a page of its own: a router with only the region route, a new atom registry,
// and a search index of the given pins served beside the fixture's other files.
import { RegistryContext } from "@effect/atom-react";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { type ReactNode, Suspense } from "react";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import {
  AtlasEntry,
  FeaturesFile,
  RegionId,
  SearchFile,
  type StringId,
  StringsFile,
} from "../src/data/schema.ts";
import type { SearchTarget } from "../src/search/index.ts";
import { SearchBox } from "../src/ui/SearchBox.tsx";
import { searchIndex } from "../tools/extract/search-index.ts";
import { FILES } from "./agent/fixture.ts";
import { serve } from "./browser.ts";
import type { featureJson } from "./builders.ts";

const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land");
export const SEARCH = "data/search.1111111111111111.json";
const entry = Schema.decodeUnknownSync(AtlasEntry)(FILES["/atlas.json"]);
const STRINGS = `/${entry.locales[0]?.strings ?? ""}`;
const strings = Schema.decodeUnknownSync(StringsFile)(FILES[STRINGS]);

/**
 * Serves the fixture with a search index of `features`, whose names are `names`. The region is
 * called Velen, so a query for "fixture" finds the pins and not the region.
 */
export const serveSearch = (
  features: ReadonlyArray<ReturnType<typeof featureJson>>,
  names: Readonly<Record<string, string>> = {},
) => {
  const decoded = Schema.decodeSync(FeaturesFile)({ region: "fixture-land", features }).features;
  return serveSearchFile(
    searchIndex({ regions: [{ id: FIXTURE_LAND, features: decoded }] }),
    names,
  );
};

/** Serves the fixture with `file` as its search index; the region is called Velen. */
export const serveSearchFile = (file: SearchFile, names: Readonly<Record<string, string>> = {}) =>
  serve({
    ...FILES,
    "/atlas.json": { ...Schema.encodeSync(AtlasEntry)(entry), search: SEARCH },
    [STRINGS]: { ...strings, strings: { ...strings.strings, "9000000": "Velen", ...names } },
    [`/${SEARCH}`]: Schema.encodeSync(SearchFile)(file),
  });

/** A router at `/fixture-land` whose region route alone renders `children`. */
export const regionRouter = (children: (region: RegionId) => ReactNode) => {
  const root = createRootRoute({ component: Outlet });
  const page = createRoute({
    getParentRoute: () => root,
    path: "$region",
    component: function Page() {
      const { region } = page.useParams();
      return <Suspense fallback={null}>{children(Schema.decodeSync(RegionId)(region))}</Suspense>;
    },
  });
  return createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ["/fixture-land"] }),
  });
};

/** Renders `children` in `regionRouter`, with a new atom registry. */
export const renderAtRegion = async (children: (region: RegionId) => ReactNode) => {
  const router = regionRouter(children);
  const screen = await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <RouterProvider router={router} />
    </RegistryContext.Provider>,
  );
  return { router, screen };
};

/**
 * The search box at `/fixture-land`, its choices in the page's region pushed onto `chosen`, the
 * items it opens there onto `items`.
 */
export const renderSearch = (chosen: Array<SearchTarget> = [], items: Array<StringId> = []) =>
  renderAtRegion((region) => (
    <SearchBox
      region={region}
      onChoose={(target) => chosen.push(target)}
      onItem={(name) => items.push(name)}
    />
  ));

/** The result whose name is `name`, before what and where it is: "Old Quay" finds "Old Quay, Harbor · …". */
export const resultOption = (name: string) =>
  page.getByRole("option", {
    name: new RegExp(`^${name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, "\\$&")}(?:, |$)`, "u"),
  });
