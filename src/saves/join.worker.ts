import type { JoinReply, JoinRequest, JournalChunk } from "./join-worker.ts";
import { joinSnapshot } from "./progress.ts";

const journal: Array<JournalChunk["chunk"][number]> = [];
self.onmessage = ({ data }: MessageEvent<JoinRequest | JournalChunk>) => {
  if ("chunk" in data) {
    journal.push(...data.chunk);
    return;
  }
  const { snapshot, label, index, atlasBuild, syncedAt } = data;
  const { snapshot: _, ...result } = joinSnapshot(
    snapshot.journal === undefined ? snapshot : { ...snapshot, journal },
    label,
    { ...index, evidence: () => true },
    atlasBuild,
    syncedAt,
  );
  self.postMessage(result satisfies JoinReply);
};
