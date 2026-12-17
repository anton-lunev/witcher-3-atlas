import { setImmediate } from "node:timers/promises";
import { afterEach, expect, test, vi } from "vitest";
import { holdTileBytes, tileBytes } from "../../src/map/tile-bytes.ts";

const URL_A = "/data/regions/fixture-land/tiles/regional-0000000000000000/0/0/0.webp";

// A fetch that answers when told to and rejects once its signal aborts.
const pendingFetch = () => {
  const answers: Array<() => void> = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, options) =>
      new Promise<Response>((resolve, reject) => {
        answers.push(() => resolve(new Response("bytes")));
        options?.signal?.addEventListener("abort", () => reject(options.signal?.reason));
      }),
  );
  return { spy, answer: () => answers.shift()?.() };
};

afterEach(() => vi.restoreAllMocks());

test("readers of one URL share a request that only the last of them to abort cancels", async () => {
  const { spy, answer } = pendingFetch();
  const first = new AbortController();
  const second = new AbortController();
  const a = tileBytes(URL_A, first.signal);
  const b = tileBytes(URL_A, second.signal);
  expect(spy).toHaveBeenCalledTimes(1);
  first.abort(new Error("evicted"));
  await expect(a).rejects.toThrow("evicted");
  expect(spy.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
  answer();
  expect(await (await b).text()).toBe("bytes");

  const third = new AbortController();
  const c = tileBytes(URL_A, third.signal);
  expect(spy).toHaveBeenCalledTimes(2);
  third.abort(new Error("evicted"));
  await expect(c).rejects.toThrow("evicted");
  expect(spy.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
});

test("a late body from an aborted request cannot replace a new map's held bytes", async () => {
  const response = new Response();
  let finish!: (blob: Blob) => void;
  const body = new Promise<Blob>((resolve) => {
    finish = resolve;
  });
  const read = vi.spyOn(response, "blob").mockReturnValue(body);
  const fetches = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response)
    .mockResolvedValueOnce(new Response("new"));
  const previous = new AbortController();
  const first = tileBytes(URL_A, previous.signal);
  await setImmediate();
  expect(read).toHaveBeenCalledOnce();
  previous.abort(new Error("closed"));
  const release = holdTileBytes([URL_A]);
  try {
    const next = tileBytes(URL_A, new AbortController().signal);
    await expect(first).rejects.toThrow("closed");
    const bytes = await next;
    finish(new Blob(["old"]));
    await setImmediate();
    expect(await tileBytes(URL_A, new AbortController().signal)).toBe(bytes);
    expect(fetches).toHaveBeenCalledTimes(2);
  } finally {
    release();
  }
});

test("held bytes serve a later reader without a request until released", async () => {
  const { spy, answer } = pendingFetch();
  const release = holdTileBytes([URL_A]);
  const first = tileBytes(URL_A, new AbortController().signal);
  answer();
  await first;
  expect(await (await tileBytes(URL_A, new AbortController().signal)).text()).toBe("bytes");
  expect(spy).toHaveBeenCalledTimes(1);
  release();
  const next = tileBytes(URL_A, new AbortController().signal);
  expect(spy).toHaveBeenCalledTimes(2);
  answer();
  await next;
});

test("a failed response rejects every reader and is not kept", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 404 }));
  const release = holdTileBytes([URL_A]);
  const readers = [0, 1].map(() => tileBytes(URL_A, new AbortController().signal));
  for (const reader of readers) await expect(reader).rejects.toThrow("404");
  await expect(tileBytes(URL_A, new AbortController().signal)).rejects.toThrow("404");
  expect(fetch).toHaveBeenCalledTimes(2);
  release();
});
