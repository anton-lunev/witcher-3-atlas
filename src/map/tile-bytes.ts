// One request per tile URL: the base layers, the overview inset and the mirrors share it. A fetch
// and an <img> of the same URL went out together and both downloaded the tile (docs/performance.md, Tiles).
interface Request {
  readonly bytes: Promise<Blob>;
  readonly controller: AbortController;
  waiting: number;
}

const inFlight = new Map<string, Request>();
const held = new Map<string, { count: number; bytes: Blob | undefined }>();

// An idle <img> can download the same tile again while fetch is still running.
export const hasTileRequest = (url: string): boolean => inFlight.has(url) || held.has(url);

// Keeps the bytes of these URLs once fetched, for a reader that comes after the tile layers.
export function holdTileBytes(urls: Iterable<string>): () => void {
  const mine = [...new Set(urls)];
  for (const url of mine) {
    const entry = held.get(url) ?? { count: 0, bytes: undefined };
    entry.count++;
    held.set(url, entry);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const url of mine) {
      const entry = held.get(url);
      if (entry !== undefined && --entry.count === 0) held.delete(url);
    }
  };
}

function request(url: string): Request {
  const controller = new AbortController();
  const bytes = fetch(url, { signal: controller.signal }).then((response) => {
    if (!response.ok) throw new Error(`tile ${url}: ${response.status}`);
    return response.blob();
  });
  const started: Request = { bytes, controller, waiting: 0 };
  const done = (blob?: Blob) => {
    if (inFlight.get(url) !== started) return;
    inFlight.delete(url);
    const entry = held.get(url);
    if (entry !== undefined && blob !== undefined) entry.bytes = blob;
  };
  bytes.then(done, () => done());
  inFlight.set(url, started);
  return started;
}

// The request is aborted only when every reader waiting for it has aborted.
export function tileBytes(url: string, signal: AbortSignal): Promise<Blob> {
  if (signal.aborted) return Promise.reject(signal.reason);
  const kept = held.get(url)?.bytes;
  if (kept !== undefined) return Promise.resolve(kept);
  const shared = inFlight.get(url) ?? request(url);
  shared.waiting++;
  return new Promise<Blob>((resolve, reject) => {
    let waiting = true;
    const leave = () => {
      if (!waiting) return false;
      waiting = false;
      shared.waiting--;
      signal.removeEventListener("abort", abort);
      return true;
    };
    const abort = () => {
      if (!leave()) return;
      if (shared.waiting === 0) {
        if (inFlight.get(url) === shared) inFlight.delete(url);
        shared.controller.abort(signal.reason);
      }
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    shared.bytes.then(
      (blob) => {
        if (leave()) resolve(blob);
      },
      (error: unknown) => {
        if (leave()) reject(error);
      },
    );
  });
}
