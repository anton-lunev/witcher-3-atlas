// Shared pieces of the browser tests. Runs in the browser: no `node:` imports.
// App-free: the app's own helpers are in `open-app.ts`.
import { vi } from "vitest";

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

/** The URLs `fetch` was called with, in call order. */
export const requestedUrls = (spy: ReturnType<typeof serve>): Array<string> =>
  spy.mock.calls.map(([input]) => urlOf(input));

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

/** A settings row with an empty visible rectangle: the bounds are a point. */
export const POINT_BOUNDS = { minX: 100, minY: 50, maxX: 100, maxY: 50 };

/** A catalog text with its `{{name}}` placeholders filled in, as i18next fills them. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]));

/** Waits long enough for a late frame, request or navigation to show up. */
export const quiet = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 300));

/** Waits `ms` milliseconds: for a reaction that comes after a known delay. */
export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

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
