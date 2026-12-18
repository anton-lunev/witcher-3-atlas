// Oracle: your progress, its two sources and what shows (docs/ui.md 6.18 and 6.24).
//
// Laws, each against a small model that knows only the rules as docs/ui.md states them:
// - L1 shown: what shows follows 6.18 for every sequence of marks, unmarks, save choices and saves.
//   A key the save can record (a tracked kind, not in the source's `untracked`) shows the save's
//   state; every other key shows the manual mark (owner, 2026-12-12, D1).
// - L1 loading: while the source is still read, no key shows a mark the loaded source would hide.
// - L2 round trip: Export, then Replace keeps hidden marks and shows failed as completed.
// - L4 merge keeps the rest: Merge leaves every key the file does not name as it was.
// - D2 merge keeps the higher state. D1 leaves a different build's untracked keys behind.
// - L6 any stored string reads without a throw, and no key is both readable and unreadable.
// The storage laws (L3 unreadable entries, L5 Reset) live in progress-storage.oracle.test.ts.
//
// Limits: keys come from one small pool that holds one key of each kind the shown rule tells apart;
// the oracle does not judge the save picker, the join (save-join.oracle.test.ts) or the UI.
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  decodeProgressFile,
  EMPTY_PROGRESS,
  found,
  mergeProgress,
  readStoredProgress,
  setFound,
  toggleFound,
  type Progress,
} from "../../src/state/progress-model.ts";
import {
  fillUntracked,
  progressFileOf,
  progressFileSource,
  saveEvidence,
  savedStateOf,
  showProgress,
  showProgressLoading,
  splitProgress,
  type SaveState,
} from "../../src/saves/progress.ts";

const AUTHORITY =
  "docs/ui.md 6.18 (What shows; Merge and Replace) and 6.24; owner rulings D1 and D2, 2026-12-12";

// One key of each kind the rule tells apart. Herbs are tracked here: the fixture region is flagged.
const KEYS = [
  "quest:q1",
  "objective:q1/o1",
  "container:velen/W3Container/tagged",
  "container:velen/W3Container/untagged",
  "gwent:card_1",
  "feature:velen/RoadSign/sign",
  "feature:velen/BanditCamp/camp",
  "feature:velen/W3Herb/herb",
  "feature:velen/Merchant/smith",
  "feature:velen/Cave/cave",
] as const;
type Key = (typeof KEYS)[number];
const evidence = saveEvidence({ regions: [{ id: "velen", herbTags: true } as never] });

// The model's own reading of 6.18's list of kinds a save gives evidence for.
const TRACKED_PIN_TYPES = new Set(["RoadSign", "BanditCamp", "W3Herb"]);
const trackedKind = (key: string): boolean => {
  const [kind, rest = ""] = key.split(":");
  if (kind === "feature") return TRACKED_PIN_TYPES.has(rest.split("/")[1] ?? "");
  return kind === "quest" || kind === "objective" || kind === "container" || kind === "gwent";
};
const STATES: ReadonlyArray<SaveState> = ["known", "discovered", "active", "completed", "failed"];

// 6.18: discovered and completed count as found; failed reads as completed.
const countsFound = (state: SaveState | undefined): boolean =>
  state === "discovered" || state === "completed" || state === "failed";

const key = fc.constantFrom(...KEYS);
const saveEntries = fc.dictionary(
  fc.constantFrom(...KEYS.filter(trackedKind)),
  fc.constantFrom(...STATES),
);
// The source's untracked keys are build data: tracked kinds only.
const untrackedKeys = fc.subarray(KEYS.filter(trackedKind));
// A save never records an untracked key (the join has no tag for it), so `resolve` drops one.
const recordable = (
  save: Readonly<Record<string, SaveState>>,
  untracked: ReadonlyArray<string>,
): Readonly<Record<string, SaveState>> =>
  Object.fromEntries(Object.entries(save).filter(([k]) => !untracked.includes(k)));

const trackingIndex = (untracked: ReadonlyArray<string>) => ({
  untracked: new Set(untracked),
  factOnly: new Set<string>(),
  featuresByTag: new Map<string, never>(),
  containersByTag: new Map<string, string>(),
  containersByFact: new Map<string, string>(),
});

const sourceOf = (save: Readonly<Record<string, SaveState>>, untracked: ReadonlyArray<string>) =>
  fillUntracked(
    progressFileSource({
      save,
      label: undefined,
      previous: undefined,
      replace: true,
      atlasBuild: "b",
      now: 1,
    }),
    trackingIndex(untracked),
  );

// ---------------------------------------------------------------- L1: what shows
type Action =
  | { readonly t: "mark"; readonly k: Key; readonly v: boolean }
  | { readonly t: "toggle"; readonly k: Key }
  | { readonly t: "choose"; readonly mode: "latest" | "manual" }
  | { readonly t: "save"; readonly entries: Readonly<Record<string, SaveState>> };
interface ShownHistory {
  readonly untracked: ReadonlyArray<Key>;
  readonly actions: ReadonlyArray<Action>;
}
const shownHistory: fc.Arbitrary<ShownHistory> = fc.record({
  untracked: untrackedKeys,
  actions: fc.array(
    fc.oneof(
      fc.record({ t: fc.constant("mark" as const), k: key, v: fc.boolean() }),
      fc.record({ t: fc.constant("toggle" as const), k: key }),
      fc.record({
        t: fc.constant("choose" as const),
        mode: fc.constantFrom("latest" as const, "manual" as const),
      }),
      fc.record({ t: fc.constant("save" as const), entries: saveEntries }),
    ),
    { maxLength: 20 },
  ),
});

interface Shown {
  readonly found: Readonly<Record<string, boolean>>;
  readonly loading: Readonly<Record<string, boolean>>;
}
oracleProperty<ShownHistory, ReadonlyArray<Shown>>({
  id: "progress-shown",
  law: {
    statement:
      "After every action, a key the chosen save can record shows found exactly when the save's state is discovered, completed or failed; every other key, and every key in Manual marks only, shows found exactly when the player's last mark or toggle left it marked. While the source is still loading, a key shows found only if it shows found once the source has loaded.",
    authority: AUTHORITY,
    limits:
      "One save at a time, built from a progress file's entries; the join that fills a real source is judged by save-join.oracle.test.ts. Marks go through the pure progress model, not the storage lock.",
  },
  resolve: (h) => ({
    ...h,
    actions: h.actions.map((a) =>
      a.t === "save" ? { ...a, entries: recordable(a.entries, h.untracked) } : a,
    ),
  }),
  owns: [
    "src/saves/progress.ts#showProgress",
    "src/saves/progress.ts#showProgressLoading",
    "src/saves/progress.ts#fillUntracked",
    "src/state/progress-model.ts#setFound",
    "src/state/progress-model.ts#toggleFound",
  ],
  histories: {
    arbitrary: shownHistory,
    runs: 300,
    fixedSeeds: [7, 2026],
    states: ["untracked mark under a save", "tracked mark hidden by a save"],
    measured: ["manual mode with a save"],
    constructed: [
      {
        // Finding 2: the Moonblade container has no save tag; a save is loaded and the mark stays.
        name: "untracked container marked while a save shows",
        enters: ["untracked mark under a save"],
        build: (h) => ({
          untracked: ["container:velen/W3Container/untagged"],
          actions: [
            ...h.actions.slice(0, 17),
            { t: "choose", mode: "latest" },
            { t: "mark", k: "container:velen/W3Container/untagged", v: true },
            { t: "save", entries: {} },
          ],
        }),
      },
      {
        name: "tracked container marked while a save shows",
        enters: ["tracked mark hidden by a save"],
        build: (h) => ({
          untracked: h.untracked.filter((k) => k !== "container:velen/W3Container/tagged"),
          actions: [
            ...h.actions.slice(0, 17),
            { t: "choose", mode: "latest" },
            { t: "mark", k: "container:velen/W3Container/tagged", v: true },
            { t: "save", entries: {} },
          ],
        }),
      },
    ],
  },
  // The model keeps the player's marks as a set and the last save; it never reads production output.
  model: (history) => {
    const marks = new Set<string>();
    let mode = "latest";
    let save: Readonly<Record<string, SaveState>> | undefined;
    return history.actions.map((a) => {
      if (a.t === "mark") {
        if (a.v) marks.add(a.k);
        else marks.delete(a.k);
      }
      if (a.t === "toggle") {
        if (marks.has(a.k)) marks.delete(a.k);
        else marks.add(a.k);
      }
      if (a.t === "choose") mode = a.mode;
      if (a.t === "save") save = a.entries;
      const recorded = (k: string) =>
        mode !== "manual" && trackedKind(k) && !history.untracked.includes(k as Key);
      const shown = Object.fromEntries(
        KEYS.map((k) => [
          k,
          save !== undefined && recorded(k) ? countsFound(save[k]) : marks.has(k),
        ]),
      );
      // Loading hides every tracked kind: the untracked list is not known before the source is.
      const loading = Object.fromEntries(
        KEYS.map((k) => [k, mode === "manual" || !trackedKind(k) ? marks.has(k) : false]),
      );
      return { found: shown, loading };
    });
  },
  // Production path: marks through the progress model, stored as JSON and read back, as the atom
  // does; the source through progressFileSource and fillUntracked; what shows through showProgress.
  driver: (history, observe) => {
    let stored = JSON.stringify(EMPTY_PROGRESS);
    let mode: "latest" | "manual" = "latest";
    let save: Readonly<Record<string, SaveState>> | undefined;
    for (const a of history.actions) {
      let manual: Progress = readStoredProgress(stored).progress;
      if (a.t === "mark") manual = setFound(manual, a.k, a.v);
      if (a.t === "toggle") manual = toggleFound(manual, a.k);
      if (a.t === "choose") mode = a.mode;
      if (a.t === "save") save = a.entries;
      stored = JSON.stringify(manual);
      const read = readStoredProgress(stored).progress;
      const source = save === undefined ? undefined : sourceOf(save, history.untracked);
      const shown = showProgress(read, source, { mode }, evidence);
      const loading = showProgressLoading(read, { mode }, evidence);
      if (source !== undefined && mode !== "manual") {
        if (history.untracked.some((k) => found(read, k)))
          observe("reach", "untracked mark under a save");
        if (KEYS.some((k) => trackedKind(k) && !history.untracked.includes(k) && found(read, k)))
          observe("reach", "tracked mark hidden by a save");
      }
      if (source !== undefined && mode === "manual") observe("reach", "manual mode with a save");
      observe("shown", {
        found: Object.fromEntries(KEYS.map((k) => [k, found(shown, k)])),
        loading: Object.fromEntries(KEYS.map((k) => [k, found(loading, k)])),
      });
    }
  },
  check: (_history, observations, expected) => {
    const shown = observations.filter((o) => o.checkpoint === "shown").map((o) => o.value as Shown);
    return (
      differs(
        "shown",
        "L1 shown",
        shown.map((s) => s.found),
        expected.map((e) => e.found),
      ) ??
      differs(
        "shown",
        "L1 loading",
        shown.map((s) => s.loading),
        expected.map((e) => e.loading),
      ) ??
      pass
    );
  },
  calibrations: [
    {
      // The bug of finding 2: the save hides the untracked container's mark.
      name: "a save that hides an untracked mark",
      law: "L1 shown",
      history: { constructed: "untracked container marked while a save shows" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "shown"
            ? {
                ...o,
                value: {
                  ...(o.value as Shown),
                  found: {
                    ...(o.value as Shown).found,
                    "container:velen/W3Container/untagged": false,
                  },
                },
              }
            : o,
        ),
    },
    {
      name: "loading shows a mark the save will hide",
      law: "L1 loading",
      history: { constructed: "tracked container marked while a save shows" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "shown"
            ? {
                ...o,
                value: {
                  ...(o.value as Shown),
                  loading: {
                    ...(o.value as Shown).loading,
                    "container:velen/W3Container/tagged": true,
                  },
                },
              }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------- L2: Export → Replace
interface RoundTrip {
  readonly marks: ReadonlyArray<Key>;
  readonly untracked: ReadonlyArray<Key>;
  readonly save: Readonly<Record<string, SaveState>>;
}
const roundTrip: fc.Arbitrary<RoundTrip> = fc.record({
  marks: fc.subarray([...KEYS]),
  untracked: untrackedKeys,
  save: saveEntries,
});
const marksOf = (marks: ReadonlyArray<string>): Progress =>
  marks.reduce((progress, k) => setFound(progress, k, true), EMPTY_PROGRESS);
interface Read {
  readonly manual: ReadonlyArray<string>;
  readonly found: Readonly<Record<string, boolean>>;
  readonly saved: Readonly<Record<string, SaveState | null>>;
}
const readOf = (manual: Progress, source: ReturnType<typeof sourceOf>): Read => {
  const shown = showProgress(manual, source, { mode: "latest" }, evidence);
  return {
    manual: KEYS.filter((k) => found(manual, k)),
    found: Object.fromEntries(KEYS.map((k) => [k, found(shown, k)])),
    saved: Object.fromEntries(KEYS.map((k) => [k, savedStateOf(source, k) ?? null])),
  };
};
oracleProperty<RoundTrip, Read>({
  id: "progress-export-replace",
  law: {
    statement:
      "Export, then Replace into a browser with no progress, keeps even hidden manual marks, shows every key found exactly as before, and each save state as before with failed read as completed.",
    authority: AUTHORITY,
    limits:
      "The import's ID check against the atlas is not run (every pool key is known). The untracked list returns through fillUntracked, as the re-join step does for a progress-file source.",
  },
  resolve: (h) => ({ ...h, save: recordable(h.save, h.untracked) }),
  owns: [
    "src/saves/progress.ts#progressFileOf",
    "src/saves/progress.ts#splitProgress",
    "src/saves/progress.ts#progressFileSource",
    "src/state/progress-model.ts#decodeProgressFile",
  ],
  histories: {
    arbitrary: roundTrip,
    runs: 300,
    fixedSeeds: [11],
    states: ["failed key"],
    constructed: [
      {
        name: "a failed quest",
        enters: ["failed key"],
        build: (h) => ({
          ...h,
          untracked: h.untracked.filter((k) => k !== "quest:q1"),
          save: { ...h.save, "quest:q1": "failed" },
        }),
      },
    ],
  },
  // Before and after are the same marks and states, except that a failed state travels as completed.
  model: (h) => ({
    manual: h.marks,
    found: Object.fromEntries(
      KEYS.map((k) => [
        k,
        trackedKind(k) && !h.untracked.includes(k) ? countsFound(h.save[k]) : h.marks.includes(k),
      ]),
    ),
    saved: Object.fromEntries(
      KEYS.map((k) => {
        const state = h.save[k];
        return [k, state === undefined ? null : state === "failed" ? "completed" : state];
      }),
    ),
  }),
  driver: (h, observe) => {
    const source = sourceOf(h.save, h.untracked);
    if (Object.values(h.save).includes("failed")) observe("reach", "failed key");
    const text = JSON.stringify(progressFileOf(marksOf(h.marks), source, "b"));
    const file = decodeProgressFile(text);
    if (file === undefined) {
      observe("after", "unreadable file");
      return;
    }
    const { manual, save } = splitProgress(file);
    const replaced = fillUntracked(
      progressFileSource({
        save,
        label: file.save,
        previous: undefined,
        replace: true,
        atlasBuild: "b",
        now: 2,
      }),
      trackingIndex(h.untracked),
    );
    observe("after", readOf(manual, replaced));
  },
  check: (_h, observations, expected) =>
    differs(
      "after",
      "L2 round trip",
      observations.find((o) => o.checkpoint === "after")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "failed kept as failed",
      law: "L2 round trip",
      history: { constructed: "a failed quest" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "after"
            ? {
                ...o,
                value: {
                  ...(o.value as Read),
                  saved: { ...(o.value as Read).saved, "quest:q1": "failed" },
                },
              }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------- L4 and D2: Merge
interface MergeHistory {
  readonly otherBuild: boolean;
  readonly before: Readonly<Record<string, SaveState>>;
  readonly file: Readonly<Record<string, SaveState>>;
  readonly marks: ReadonlyArray<Key>;
  readonly fileMarks: ReadonlyArray<Key>;
}
const mergeHistory: fc.Arbitrary<MergeHistory> = fc.record({
  otherBuild: fc.boolean(),
  before: saveEntries,
  file: saveEntries,
  marks: fc.subarray([...KEYS]),
  fileMarks: fc.subarray([...KEYS]),
});
interface Merged {
  readonly stale: boolean;
  readonly save: Readonly<Record<string, SaveState>>;
  readonly marks: ReadonlyArray<string>;
}
oracleProperty<MergeHistory, Merged>({
  id: "progress-merge",
  law: {
    statement:
      "Merge keeps the other marks and save states (L4), takes the higher overlapping state (D2) and never carries untracked keys from another build (D1).",
    authority: AUTHORITY,
    limits:
      "The order is known, discovered, active, completed, failed. Labels and whether a same-build list is reused are not judged.",
  },
  owns: ["src/saves/progress.ts#progressFileSource", "src/state/progress-model.ts#mergeProgress"],
  histories: {
    arbitrary: mergeHistory,
    runs: 300,
    fixedSeeds: [3],
    states: ["file holds a lower state", "different build"],
    constructed: [
      {
        // REPORT.md D2: an old backup that still says active for a quest the browser has completed.
        name: "an old backup merged over newer progress",
        enters: ["file holds a lower state", "different build"],
        build: (h) => ({
          ...h,
          otherBuild: true,
          before: { ...h.before, "quest:q1": "completed" },
          file: { ...h.file, "quest:q1": "active" },
        }),
      },
    ],
  },
  // A key's merged state is the higher of the two sides; marks are the union.
  model: (h) => {
    const save = Object.fromEntries(
      KEYS.flatMap((k) => {
        const best = STATES.findLast((state) => state === h.before[k] || state === h.file[k]);
        return best === undefined ? [] : [[k, best]];
      }),
    );
    return { stale: false, save, marks: [...new Set([...h.marks, ...h.fileMarks])].sort() };
  },
  driver: (h, observe) => {
    if (
      Object.entries(h.file).some(
        ([k, s]) => h.before[k] !== undefined && STATES.indexOf(s) < STATES.indexOf(h.before[k]!),
      )
    )
      observe("reach", "file holds a lower state");
    const previous = progressFileSource({
      save: h.before,
      label: undefined,
      previous: undefined,
      replace: true,
      atlasBuild: h.otherBuild ? "old" : "b",
      now: 1,
    });
    if (h.otherBuild) observe("reach", "different build");
    const merged = progressFileSource({
      save: h.file,
      label: undefined,
      previous: { ...previous, untracked: ["container:old"] },
      replace: false,
      atlasBuild: "b",
      now: 2,
    });
    const manual = mergeProgress(marksOf(h.marks), marksOf(h.fileMarks));
    observe("merged", {
      stale: h.otherBuild && merged.untracked?.includes("container:old") === true,
      save: merged.entries,
      marks: Object.keys(manual.entries)
        .filter((k) => found(manual, k))
        .sort(),
    });
  },
  check: (h, observations, expected) => {
    const merged = observations.find((o) => o.checkpoint === "merged")?.value as Merged;
    const untouched = (save: Readonly<Record<string, SaveState>>) =>
      Object.fromEntries(Object.entries(save).filter(([k]) => !(k in h.file)));

    return (
      differs(
        "merged",
        "L4 merge keeps the rest",
        untouched(merged.save),
        untouched(expected.save),
      ) ??
      differs("merged", "L4 merge keeps the rest", merged.marks, expected.marks) ??
      differs("merged", "D2 merge keeps the higher state", merged.save, expected.save) ??
      differs("merged", "D1 stale tracking", merged.stale, expected.stale) ??
      pass
    );
  },
  calibrations: [
    {
      name: "another build's tags carried over",
      law: "D1 stale tracking",
      history: { constructed: "an old backup merged over newer progress" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "merged" ? { ...o, value: { ...(o.value as Merged), stale: true } } : o,
        ),
    },
    {
      name: "the file's state wins",
      law: "D2 merge keeps the higher state",
      history: { constructed: "an old backup merged over newer progress" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "merged"
            ? {
                ...o,
                value: {
                  ...(o.value as Merged),
                  save: { ...(o.value as Merged).save, "quest:q1": "active" },
                },
              }
            : o,
        ),
    },
    {
      name: "a mark dropped",
      law: "L4 merge keeps the rest",
      history: { constructed: "an old backup merged over newer progress" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "merged"
            ? { ...o, value: { ...(o.value as Merged), marks: ["feature:velen/Cave/nowhere"] } }
            : o,
        ),
    },
  ],
});

// ---------------------------------------------------------------- L6: any stored string
const STATUSES = ["ready", "future", "invalid", "unavailable", "loading"];
const entryValue = fc.oneof(
  fc.constant({ manual: { source: "manual", state: "found" } }),
  fc.constant({ manual: { source: "manual", state: "not-found" } }),
  fc.record({
    save: fc.record({ source: fc.constant("save"), state: fc.constantFrom(...STATES) }),
  }),
  fc.jsonValue(),
);
const storedString = fc.oneof(
  fc.string(),
  fc.json(),
  fc
    .record({
      version: fc.oneof(fc.constant(1), fc.constant(2), fc.jsonValue()),
      entries: fc.oneof(fc.dictionary(key, entryValue), fc.jsonValue()),
    })
    .map((v) => JSON.stringify(v)),
);
interface ReadResult {
  readonly threw: boolean;
  readonly status: string;
  readonly both: ReadonlyArray<string>;
}
oracleProperty<string, ReadResult>({
  id: "progress-read-any-string",
  law: {
    statement:
      "Reading any stored string never throws, gives one of the five statuses, and never lists a key both as readable progress and as an unreadable entry.",
    authority: "docs/ui.md 6.18 (Current-version data is decoded entry by entry)",
    limits:
      "A partial invariant: which entries are readable is judged only for disjointness, not for each shape.",
  },
  owns: ["src/state/progress-model.ts#readStoredProgress"],
  histories: {
    arbitrary: storedString,
    runs: 500,
    fixedSeeds: [5],
    fixed: [
      {
        name: "an entry of a newer shape",
        history: '{"version":1,"entries":{"a":{"manual":{"state":"future"}}}}',
      },
    ],
  },
  model: () => ({ threw: false, status: "one of the five", both: [] }),
  driver: (raw, observe) => {
    try {
      const read = readStoredProgress(raw);
      observe("read", {
        threw: false,
        status: STATUSES.includes(read.status) ? "one of the five" : read.status,
        both: Object.keys(read.progress.entries).filter((k) => Object.hasOwn(read.unreadable, k)),
      });
    } catch {
      observe("read", { threw: true, status: "none", both: [] });
    }
  },
  check: (_raw, observations: ReadonlyArray<Observation>, expected) =>
    differs("read", "L6 no throw", observations[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "a throw",
      law: "L6 no throw",
      history: { fixed: "an entry of a newer shape" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: { threw: true, status: "none", both: [] } })),
    },
  ],
});
