// Shared pieces of the browser tests. Runs in the browser: no `node:` imports.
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
