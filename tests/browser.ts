// Shared pieces of the browser tests. Runs in the browser: no `node:` imports.
import { AtomRegistry } from "effect/reactivity";
import { createElement } from "react";
import { vi } from "vitest";
import { render } from "vitest-browser-react";
import { App } from "../src/App.tsx";
import { createAppRouter } from "../src/router.tsx";

/** A 1 x 1 transparent PNG. */
export const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** The URL a `fetch` input names; the input may be a `Request`. */
export const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);

/**
 * Stubs `fetch`: a URL in `status` answers with that status, a URL in `files`
 * with the file as JSON, and any other URL with 404.
 */
export const serve = (
  files: Readonly<Record<string, unknown>>,
  status: Readonly<Record<string, number>> = {},
) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = urlOf(input);
    if (url in status) return new Response("no", { status: status[url]! });
    if (url in files) return new Response(JSON.stringify(files[url]));
    return new Response("no", { status: 404 });
  });

/** Records every image the page asks for and answers each with `answer`, a transparent pixel by default. */
export const recordImages = (answer = PIXEL): Array<string> => {
  const requested: Array<string> = [];
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    value: string,
  ) {
    if (!value.startsWith("data:")) requested.push(value);
    descriptor.set!.call(this, answer);
  });
  return requested;
};

// The map fixture: a 512 m square region whose layers have 64 px tiles at 8
// and 4 m per pixel. Level 1 lists four cells and marks 1/0 (the north-east
// quarter) absent.
export const LEVELS = [
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
];

/** An available layer of the fixture, encoded as the manifest holds it. */
export const layerOf = (kind: string) => ({
  _tag: "Available",
  kind,
  urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`,
  tileSize: 64,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  levels: LEVELS,
});

/** Both layers unavailable: a region without artwork. */
export const NO_ARTWORK = [
  { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
  { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
];

/** A region manifest, encoded as the file holds it. */
export const manifestOf = (
  id: string,
  layers: ReadonlyArray<unknown>,
  bounds = { minX: -256, minY: -256, maxX: 256, maxY: 256 },
) => ({
  id,
  gameWorld: id.replaceAll("-", "_"),
  bounds,
  layers,
  controlPoints: [],
  files: { features: "features.0000000000000000.json" },
});

let savedUrl = "";
/** Remembers the page's URL; call from `beforeEach`. */
export const saveUrl = (): void => {
  savedUrl = location.href;
};
/** Puts back the URL {@link saveUrl} remembered; call from `afterEach`. */
export const restoreUrl = (): void => {
  history.replaceState(null, "", savedUrl);
};

/** Opens the whole app at `url` with a new router; a new atom registry unless one is given. */
export const openApp = async (url: string, registry = AtomRegistry.make()) => {
  history.replaceState(null, "", url);
  const router = createAppRouter();
  const screen = await render(createElement(App, { router, registry }));
  return { router, screen };
};
