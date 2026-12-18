import { Option, Schema } from "effect";
import type {
  AtlasEntry,
  ContainerId,
  FeatureId,
  GwentCardId,
  MerchantId,
  ObjectiveId,
  QuestId,
  RegionId,
} from "../data/schema.ts";

const StoredEntry = Schema.Struct({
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

const StoredEntries = Schema.Record(Schema.String, Schema.Unknown);
const decodeEntries = Schema.decodeUnknownOption(StoredEntries);
const decodeEntry = Schema.decodeUnknownOption(StoredEntry, { onExcessProperty: "error" });
const decodeEnvelope = Schema.decodeOption(
  Schema.fromJsonString(
    Schema.Struct({ version: Schema.Natural, entries: Schema.optionalKey(Schema.Unknown) }),
  ),
);

const ProgressFile = Schema.Struct({
  version: Schema.Literal(1),
  entries: Schema.Record(Schema.String, StoredEntry),
  atlasBuild: Schema.String,
  // The save source's label (src/saves/progress.ts), decoded by the reader; version 1 readers
  // before 2026-12-11 ignore it.
  save: Schema.optionalKey(Schema.Unknown),
});

// The build a progress file and a joined save source are tied to: the game build and the
// region manifests' content hashes.
export const atlasBuildOf = (atlas: Pick<AtlasEntry, "gameBuild" | "regions">): string =>
  [
    atlas.gameBuild,
    ...atlas.regions.map(({ manifest }) => manifest.slice(manifest.lastIndexOf("/") + 1)).sort(),
  ].join("/");
const decodeFile = Schema.decodeOption(Schema.fromJsonString(ProgressFile));

type ProgressEntry = {
  readonly manual?: { readonly source: "manual"; readonly state: "found" };
  readonly save?: NonNullable<typeof StoredEntry.Type.save>;
};
export interface Progress {
  // Only the displayed progress has a save overlay. Stored marks stay in the version 1 format.
  readonly unknown?: (key: string) => boolean;
  readonly version: 1;
  readonly entries: Readonly<Record<string, ProgressEntry>>;
}

export const EMPTY_PROGRESS: Progress = { version: 1, entries: {} };
export const PROGRESS_KEY = "atlas.progress";

export interface ProgressSnapshot {
  readonly status: "ready" | "future" | "invalid" | "unavailable" | "loading";
  readonly raw?: string;
  readonly progress: Progress;
  readonly unreadable: Readonly<Record<string, unknown>>;
}

const hasObservation = ({ manual, save }: typeof StoredEntry.Type): boolean =>
  manual?.state === "found" || save !== undefined;

const normaliseEntry = ({ manual, save }: typeof StoredEntry.Type): ProgressEntry => ({
  ...(manual?.state === "found" ? { manual: { source: "manual", state: "found" } } : {}),
  ...(save === undefined ? {} : { save }),
});

export function readStoredProgress(raw: string | undefined): ProgressSnapshot {
  if (raw === undefined) return { status: "ready", progress: EMPTY_PROGRESS, unreadable: {} };
  const envelope = Option.getOrUndefined(decodeEnvelope(raw));
  const entries = Option.getOrUndefined(decodeEntries(envelope?.entries));
  const status =
    envelope !== undefined && envelope.version > 1
      ? "future"
      : envelope?.version === 1 && entries !== undefined
        ? "ready"
        : "invalid";
  const readable: Array<[string, ProgressEntry]> = [];
  const unreadable: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(entries ?? {})) {
    const entry = Option.getOrUndefined(decodeEntry(value));
    if (entry === undefined) unreadable.push([key, value]);
    else if (hasObservation(entry)) {
      readable.push([key, normaliseEntry(entry)]);
    }
  }
  return {
    status,
    raw,
    progress: { version: 1, entries: Object.fromEntries(readable) },
    unreadable: Object.fromEntries(unreadable),
  };
}

export const featureProgressKey = (id: FeatureId | MerchantId): string => `feature:${id}`;
export const containerProgressKey = (id: ContainerId): string => `container:${id}`;
// Every container key of a region starts with this: a container ID starts with its region.
export const regionContainerPrefix = (region: RegionId): string => `container:${region}/`;
export const questProgressKey = (id: QuestId): string => `quest:${id}`;
export const objectiveProgressKey = (id: ObjectiveId): string => `objective:${id}`;
// A Gwent card the player owns (docs/ui.md §6.23).
export const gwentProgressKey = (id: GwentCardId): string => `gwent:${id}`;

export function found(progress: Progress, key: string): boolean {
  const entry = progress.entries[key];
  if (entry?.manual !== undefined) return true;
  return entry?.save?.state === "discovered" || entry?.save?.state === "completed";
}

export const progressOf = (progress: Progress, key: string): boolean | undefined =>
  found(progress, key) || (progress.unknown?.(key) ? undefined : false);

export function toggleFound(progress: Progress, key: string): Progress {
  return setFound(progress, key, !found(progress, key));
}

export function setFound(progress: Progress, key: string, marked: boolean): Progress {
  const entry = progress.entries[key];
  if (marked === (entry?.manual !== undefined)) return progress;
  const entries = { ...progress.entries };
  if (marked) entries[key] = { ...entry, manual: { source: "manual", state: "found" } };
  else if (entry?.save !== undefined) entries[key] = { save: entry.save };
  else delete entries[key];
  return { ...progress, entries };
}

export function decodeProgressFile(
  text: string,
): (Progress & { readonly atlasBuild: string; readonly save?: unknown }) | undefined {
  const file = Option.getOrUndefined(decodeFile(text));
  if (file === undefined) return undefined;
  const entries = Object.fromEntries(
    Object.entries(file.entries).flatMap(([id, entry]) =>
      hasObservation(entry) ? [[id, normaliseEntry(entry)]] : [],
    ),
  );
  return { ...file, entries };
}

const SKIPPED_ID_LIMIT = 10;

export function importProgress(incoming: Progress, known: ReadonlySet<string>) {
  const accepted: Array<[string, ProgressEntry]> = [];
  const skipped: Array<string> = [];
  let skippedCount = 0;
  for (const [key, entry] of Object.entries(incoming.entries)) {
    if (known.has(key)) accepted.push([key, entry]);
    else {
      skippedCount += 1;
      if (skipped.length < SKIPPED_ID_LIMIT) skipped.push(key);
    }
  }
  return {
    progress: { version: incoming.version, entries: Object.fromEntries(accepted) },
    imported: accepted.length,
    skipped,
    skippedCount,
  };
}

export function mergeProgress(current: Progress, incoming: Progress): Progress {
  const entries = { ...current.entries };
  for (const [key, entry] of Object.entries(incoming.entries)) {
    entries[key] = { ...entries[key], ...entry };
  }
  return { ...current, entries };
}
