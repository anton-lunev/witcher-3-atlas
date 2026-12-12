import { Effect } from "effect";
import { joinSnapshot, type SaveJoinIndex, type SaveSource } from "./progress.ts";

export interface JoinRequest {
  readonly snapshot: Parameters<typeof joinSnapshot>[0];
  readonly label: Parameters<typeof joinSnapshot>[1];
  readonly index: Omit<SaveJoinIndex, "evidence">;
  readonly atlasBuild: string;
  readonly syncedAt: number;
}

export type JournalChunk = { readonly chunk: JoinRequest["snapshot"]["journal"] };
export type JoinReply = Omit<SaveSource, "snapshot">;

// A small join costs less than cloning the index. Large journals also occur on a build re-join.
const INLINE_LIMIT = 8192;

export const joinSave = (...args: Parameters<typeof joinSnapshot>): Effect.Effect<SaveSource> => {
  const [snapshot, label, index, atlasBuild, syncedAt = Date.now()] = args;
  const size =
    snapshot.journal.length +
    snapshot.opened.length +
    snapshot.known.length +
    snapshot.discovered.length +
    snapshot.disabled.length;
  if (size < INLINE_LIMIT || typeof Worker === "undefined") {
    return Effect.sync(() => joinSnapshot(...args));
  }
  return Effect.promise(async (signal) => {
    const { evidence, ...files } = index;
    const worker = new Worker(new URL("./join.worker.ts", import.meta.url), { type: "module" });
    try {
      const result = await new Promise<JoinReply>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        worker.onerror = reject;
        worker.onmessageerror = reject;
        worker.onmessage = ({ data }: MessageEvent<JoinReply>) => resolve(data);
        // postMessage serializes on the calling thread. Yield between batches even on a cold worker.
        const send = async () => {
          const { journal } = snapshot;
          const batch = 4096;
          for (let start = 0; start < journal.length; start += batch) {
            if (signal.aborted) return;
            worker.postMessage({
              chunk: journal.slice(start, start + batch),
            } satisfies JournalChunk);
            await new Promise<void>((resume) => setTimeout(resume, 0));
          }
          if (signal.aborted) return;
          worker.postMessage({
            snapshot: { ...snapshot, journal: [] },
            label,
            index: files,
            atlasBuild,
            syncedAt,
          } satisfies JoinRequest);
        };
        void send().catch(reject);
      });
      // Evidence is a closure over the atlas flags and cannot cross a worker boundary.
      const entries = Object.fromEntries(
        Object.entries(result.entries).filter(([key]) => evidence(key)),
      );
      return { ...result, entries, snapshot };
    } finally {
      worker.terminate();
    }
  });
};
