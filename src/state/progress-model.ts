import { Option, Schema } from "effect";
import type { ContainerId, FeatureId, MerchantId, ObjectiveId, QuestId } from "../data/schema.ts";

const ProgressEntry = Schema.Struct({
  manual: Schema.optionalKey(
    Schema.Struct({
      source: Schema.Literal("manual"),
      state: Schema.Literals(["found", "not-found"]),
    }),
  ),
  save: Schema.optionalKey(
    Schema.Struct({
      source: Schema.Literal("save"),
      state: Schema.Literals(["known", "discovered", "disabled", "active", "completed"]),
    }),
  ),
});

export const Progress = Schema.Struct({
  version: Schema.Literal(1),
  entries: Schema.Record(Schema.String, ProgressEntry),
});
export type Progress = typeof Progress.Type;

const ProgressFile = Schema.Struct({ ...Progress.fields, atlasBuild: Schema.String });
const decodeFile = Schema.decodeOption(Schema.fromJsonString(ProgressFile));

export const EMPTY_PROGRESS: Progress = { version: 1, entries: {} };

export const featureProgressKey = (id: FeatureId | MerchantId): string => `feature:${id}`;
export const containerProgressKey = (id: ContainerId): string => `container:${id}`;
export const questProgressKey = (id: QuestId): string => `quest:${id}`;
export const objectiveProgressKey = (id: ObjectiveId): string => `objective:${id}`;

export function found(progress: Progress, key: string): boolean {
  const entry = progress.entries[key];
  if (entry?.manual !== undefined) return entry.manual.state === "found";
  return entry?.save?.state === "discovered" || entry?.save?.state === "completed";
}

export function toggleFound(progress: Progress, key: string): Progress {
  return {
    ...progress,
    entries: {
      ...progress.entries,
      [key]: {
        ...progress.entries[key],
        manual: { source: "manual", state: found(progress, key) ? "not-found" : "found" },
      },
    },
  };
}

export function decodeProgressFile(text: string): typeof ProgressFile.Type | undefined {
  return Option.getOrUndefined(decodeFile(text));
}

export function importProgress(incoming: Progress, known: ReadonlySet<string>) {
  const accepted: Array<[string, typeof ProgressEntry.Type]> = [];
  const skipped: Array<string> = [];
  for (const [key, entry] of Object.entries(incoming.entries)) {
    if (known.has(key)) accepted.push([key, entry]);
    else skipped.push(key);
  }
  return {
    progress: { version: incoming.version, entries: Object.fromEntries(accepted) },
    imported: accepted.length,
    skipped,
  };
}

export function mergeProgress(current: Progress, incoming: Progress): Progress {
  const entries = { ...current.entries };
  for (const [key, entry] of Object.entries(incoming.entries)) {
    entries[key] = { ...entries[key], ...entry };
  }
  return { ...current, entries };
}
