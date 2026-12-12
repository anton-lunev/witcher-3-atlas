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

const FIXTURE_LAND = "fixture-land";
export const SEARCH = "data/search.1111111111111111.json";
const entry = Schema.decodeUnknownSync(AtlasEntry)(FILES["/atlas.json"]);
const STRINGS = `/${entry.locales[0]?.strings ?? ""}`;
const strings = Schema.decodeUnknownSync(StringsFile)(FILES[STRINGS]);

// Name the region Velen so a search for "fixture" only matches pins.
export const serveSearch = (
  features: (typeof FeaturesFile.Encoded)["features"],
  names: Readonly<Record<string, string>> = {},
) => {
  const region = Schema.decodeSync(FeaturesFile)({ region: FIXTURE_LAND, features });
  return serveSearchFile(
    searchIndex({ regions: [{ id: region.region, features: region.features }] }),
    names,
  );
};

export const serveSearchFile = (file: SearchFile, names: Readonly<Record<string, string>> = {}) =>
  serve({
    ...FILES,
    "/atlas.json": { ...Schema.encodeSync(AtlasEntry)(entry), search: SEARCH },
    [STRINGS]: { ...strings, strings: { ...strings.strings, "9000000": "Velen", ...names } },
    [`/${SEARCH}`]: Schema.encodeSync(SearchFile)(file),
  });

export const regionRouter = (children: (region: RegionId) => ReactNode) => {
  const root = createRootRoute({ component: Outlet });
  const route = createRoute({
    getParentRoute: () => root,
    path: "$region",
    component: function Page() {
      const { region } = route.useParams();
      return <Suspense fallback={null}>{children(Schema.decodeSync(RegionId)(region))}</Suspense>;
    },
  });
  return createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: [`/${FIXTURE_LAND}`] }),
  });
};

export const renderAtRegion = async (children: (region: RegionId) => ReactNode) => {
  const router = regionRouter(children);
  const screen = await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <RouterProvider router={router} />
    </RegistryContext.Provider>,
  );
  return { router, screen };
};

export const renderSearch = (chosen: Array<SearchTarget> = [], items: Array<StringId> = []) =>
  renderAtRegion((region) => (
    <SearchBox
      region={region}
      onChoose={(target) => chosen.push(target)}
      onItem={(name) => items.push(name)}
    />
  ));

export const resultOption = (name: string) =>
  page.getByRole("option", {
    name: new RegExp(`^${name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, "\\$&")}(?:, |$)`, "u"),
  });
