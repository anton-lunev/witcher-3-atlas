import { Effect } from "effect";
import { joinSnapshot, type SaveJoinIndex, type SaveSource } from "./progress.ts";

export interface JoinRequest {
  readonly snapshot: Parameters<typeof joinSnapshot>[0];
  readonly label: Parameters<typeof joinSnapshot>[1];
  readonly index: Omit<SaveJoinIndex, "evidence">;
  readonly atlasBuild: string;
  readonly syncedAt: number;
}

export type JournalChunk = { readonly chunk: NonNullable<JoinRequest["snapshot"]["journal"]> };
export type JoinReply = Omit<SaveSource, "snapshot">;

// A small join costs less than cloning the index. Large journals also occur on a build re-join.
const INLINE_LIMIT = 8192;

export const joinSave = (...args: Parameters<typeof joinSnapshot>): Effect.Effect<SaveSource> => {
  const [snapshot, label, index, atlasBuild, syncedAt = Date.now()] = args;
  const size =
    (snapshot.journal?.length ?? 0) +
    (snapshot.opened?.length ?? 0) +
    (snapshot.facts?.length ?? 0) +
    (snapshot.known?.length ?? 0) +
    (snapshot.discovered?.length ?? 0) +
    (snapshot.disabled?.length ?? 0);
  if (size < INLINE_LIMIT || typeof Worker === "undefined") {
    return Effect.sync(() => joinSnapshot(...args));
  }
  return Effect.tryPromise(async (signal) => {
    const { evidence: _, ...files } = index;
    const worker = new Worker(new URL("./join.worker.ts", import.meta.url), { type: "module" });
    let active = true;
    try {
      return await new Promise<JoinReply>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        worker.onerror = (event) => {
          event.preventDefault();
          reject(event);
        };
        worker.onmessageerror = reject;
        worker.onmessage = ({ data }: MessageEvent<JoinReply>) => resolve(data);
        // postMessage serializes on the calling thread. Yield between batches even on a cold worker.
        const send = async () => {
          const { journal } = snapshot;
          const batch = 4096;
          for (let start = 0; journal !== undefined && start < journal.length; start += batch) {
            if (!active || signal.aborted) return;
            worker.postMessage({
              chunk: journal.slice(start, start + batch),
            } satisfies JournalChunk);
            await new Promise<void>((resume) => setTimeout(resume, 0));
          }
          if (!active || signal.aborted) return;
          worker.postMessage({
            snapshot: journal === undefined ? snapshot : { ...snapshot, journal: [] },
            label,
            index: files,
            atlasBuild,
            syncedAt,
          } satisfies JoinRequest);
        };
        void send().catch(reject);
      });
    } finally {
      active = false;
      worker.terminate();
    }
  }).pipe(
    Effect.map((result) => {
      // Evidence is a closure over the atlas flags and cannot cross a worker boundary.
      const entries = Object.fromEntries(
        Object.entries(result.entries).filter(([key]) => index.evidence(key)),
      );
      return { ...result, entries, snapshot };
    }),
    Effect.catch(() =>
      Effect.sync(() => joinSnapshot(snapshot, label, index, atlasBuild, syncedAt)),
    ),
  );
};
