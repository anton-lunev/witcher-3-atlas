// Oracle: stored progress under edits (docs/ui.md 6.18, the paragraph on unreadable entries and
// Reset).
//
// Laws, against a model that keeps the player's marks, the unreadable entries and the backups:
// - L3: a mark or an import that names a key replaces an unreadable stored entry for that key, and
//   the entry's original value goes to the backup, the first backup of a key kept; unreadable
//   entries of other keys stay stored as they were. (Fixed by e55b84a0; this guards it.)
// - L5: Reset empties the stored record, unreadable entries included, after backing them up.
//
// Limits: one tab; the Web Lock is a FIFO stand-in and localStorage an in-memory map, so the
// oracle judges the edit logic, not cross-tab timing. The save half of an import goes to IndexedDB
// through another path and is not judged here.
import { setImmediate } from "node:timers/promises";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { AtomRegistry } from "effect/reactivity";
import { afterAll, beforeAll, vi } from "vitest";
import { PROGRESS_KEY } from "../../src/state/progress-model.ts";

// Install the browser surface before loading the atoms and restore Node's globals for the next file.
const data = new Map<string, string>();
let storage: typeof import("../../src/state/progress-storage.ts");
beforeAll(async () => {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("removeEventListener", () => {});
  let chain: Promise<unknown> = Promise.resolve();
  vi.stubGlobal("navigator", {
    locks: {
      request: (_name: string, run: () => unknown) => {
        const next = chain.then(run);
        chain = next.catch(() => undefined);
        return next;
      },
    },
  });
  storage = await import("../../src/state/progress-storage.ts");
});
afterAll(() => {
  vi.unstubAllGlobals();
});
const BACKUP_KEY = `${PROGRESS_KEY}.unreadable-backup`;

const KEYS = ["feature:a", "feature:b", "quest:c", "container:d"] as const;
type Key = (typeof KEYS)[number];
const MARK = { manual: { source: "manual", state: "found" } } as const;
// Values entry decoding rejects: a newer shape, wrong types, nulls.
const JUNK = [
  { manual: { state: "future", extra: [1, "original"] } },
  "unknown",
  null,
  7,
  [1],
  { save: { source: "save", state: "sideways" } },
] as const;

type Stored =
  | { readonly kind: "none" }
  | { readonly kind: "mark" }
  | { readonly kind: "junk"; readonly at: number };
type Edit =
  | { readonly t: "mark"; readonly keys: ReadonlyArray<Key>; readonly marked: boolean }
  | {
      readonly t: "import";
      readonly marks: ReadonlyArray<Key>;
      readonly save: ReadonlyArray<Key>;
      readonly replace: boolean;
    }
  | { readonly t: "reset" };
interface History {
  readonly stored: Readonly<Record<Key, Stored>>;
  readonly edits: ReadonlyArray<Edit>;
}
const stored: fc.Arbitrary<Stored> = fc.oneof(
  fc.record({ kind: fc.constant("none" as const) }),
  fc.record({ kind: fc.constant("mark" as const) }),
  fc.record({ kind: fc.constant("junk" as const), at: fc.nat({ max: JUNK.length - 1 }) }),
);
const keys = fc.subarray([...KEYS], { minLength: 1 });
const history: fc.Arbitrary<History> = fc.record({
  stored: fc.record({
    "feature:a": stored,
    "feature:b": stored,
    "quest:c": stored,
    "container:d": stored,
  }),
  edits: fc.array(
    fc.oneof(
      {
        weight: 3,
        arbitrary: fc.record({ t: fc.constant("mark" as const), keys, marked: fc.boolean() }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          t: fc.constant("import" as const),
          marks: fc.subarray([...KEYS]),
          save: fc.subarray([...KEYS]),
          replace: fc.boolean(),
        }),
      },
      { weight: 1, arbitrary: fc.record({ t: fc.constant("reset" as const) }) },
    ),
    { maxLength: 6 },
  ),
});

interface State {
  readonly marks: ReadonlyArray<string>;
  readonly unreadable: Readonly<Record<string, unknown>>;
  readonly backups: Readonly<Record<string, unknown>>;
}

// The model: the marks as a set, the unreadable entries by key and the first backup of each key.
function model(h: History): ReadonlyArray<State> {
  const marks = new Set<string>(KEYS.filter((k) => h.stored[k].kind === "mark"));
  const unreadable = new Map<string, unknown>();
  for (const k of KEYS) {
    const s = h.stored[k];
    if (s.kind === "junk") unreadable.set(k, JUNK[s.at]);
  }
  const backups = new Map<string, unknown>();
  const replaceUnreadable = (k: string) => {
    if (!unreadable.has(k)) return;
    if (!backups.has(k)) backups.set(k, unreadable.get(k));
    unreadable.delete(k);
  };
  return h.edits.map((edit) => {
    if (edit.t === "reset") {
      [...unreadable.keys()].forEach(replaceUnreadable);
      marks.clear();
    } else if (edit.t === "mark") {
      for (const k of edit.keys) {
        replaceUnreadable(k);
        if (edit.marked) marks.add(k);
        else marks.delete(k);
      }
    } else {
      [...edit.marks, ...edit.save].forEach(replaceUnreadable);
      if (edit.replace) marks.clear();
      edit.marks.forEach((k) => marks.add(k));
    }
    return {
      marks: [...marks].sort(),
      unreadable: Object.fromEntries(unreadable),
      backups: Object.fromEntries(backups),
    };
  });
}

const settle = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i += 1) await setImmediate();
  if (!done()) throw new Error("Progress atom did not settle in 200 turns");
};

oracleProperty<History, ReadonlyArray<State>>({
  id: "progress-storage",
  law: {
    statement:
      "After each mark, import or Reset, the stored record holds exactly the player's marks; an edit that names a key replaces that key's unreadable entry and backs up its original value, keeping the first backup; Reset clears every entry after backing up the unreadable ones; unreadable entries of keys no edit names stay as stored.",
    authority:
      "docs/ui.md 6.18 (Current-version data is decoded entry by entry; Confirming Reset); REPORT.md L3 and L5 (2026-12-11)",
    limits:
      "Single tab with a FIFO lock stand-in; the backup time is not judged; toggles and the save half of an import are left out.",
  },
  owns: ["src/state/progress-storage.ts"],
  histories: {
    arbitrary: history,
    runs: 60,
    fixedSeeds: [17],
    states: ["mark over an unreadable entry", "reset with an unreadable entry"],
    measured: ["unreadable entry kept beside an edit"],
    constructed: [
      {
        name: "mark the key whose entry is unreadable",
        enters: ["mark over an unreadable entry"],
        build: (h) => ({
          stored: { ...h.stored, "feature:a": { kind: "junk", at: 0 } },
          edits: [{ t: "mark", keys: ["feature:a"], marked: true }, ...h.edits.slice(0, 5)],
        }),
      },
      {
        name: "reset over an unreadable entry",
        enters: ["reset with an unreadable entry"],
        build: (h) => ({
          stored: { ...h.stored, "quest:c": { kind: "junk", at: 2 } },
          edits: [{ t: "reset" }, ...h.edits.slice(0, 5)],
        }),
      },
    ],
  },
  model: (h) => model(h),
  // Production path: the edit atom under its lock, as the card's toggle and the import call it.
  driver: async (h, observe) => {
    data.clear();
    const entries = Object.fromEntries(
      KEYS.flatMap((k) => {
        const s = h.stored[k];
        return s.kind === "none" ? [] : [[k, s.kind === "mark" ? MARK : JUNK[s.at]]];
      }),
    );
    data.set(PROGRESS_KEY, JSON.stringify({ version: 1, entries }));
    const registry = AtomRegistry.make();
    const unmount = registry.mount(storage.progressStorageAtom);
    try {
      await settle(() => registry.get(storage.editProgressAtom) !== undefined);
      await settle(() => registry.get(storage.progressStorageAtom).status !== "loading");
      const edit = registry.get(storage.editProgressAtom);
      if (edit === undefined) {
        observe("setup", "no edit function");
        return;
      }
      for (const e of h.edits) {
        const before = JSON.parse(data.get(PROGRESS_KEY) ?? "{}").entries ?? {};
        const isJunk = (k: string) =>
          k in before && JSON.stringify(before[k]) !== JSON.stringify(MARK);
        const named =
          e.t === "reset" ? [...KEYS] : e.t === "mark" ? e.keys : [...e.marks, ...e.save];
        if (e.t === "mark" && named.some(isJunk)) observe("reach", "mark over an unreadable entry");
        if (e.t === "reset" && KEYS.some(isJunk))
          observe("reach", "reset with an unreadable entry");
        if (e.t !== "reset" && KEYS.some((k) => isJunk(k) && !named.includes(k)))
          observe("reach", "unreadable entry kept beside an edit");
        const toProgress = (list: ReadonlyArray<string>) => ({
          version: 1 as const,
          entries: Object.fromEntries(list.map((k) => [k, MARK])),
        });
        const pending = edit(
          e.t === "reset"
            ? "reset"
            : e.t === "mark"
              ? { keys: e.keys, marked: e.marked }
              : {
                  manual: toProgress(e.marks),
                  save: Object.fromEntries(e.save.map((k) => [k, "completed" as const])),
                  replace: e.replace,
                },
        );
        let written: boolean | undefined;
        void pending.then((result) => {
          written = result;
        });
        await settle(() => written !== undefined);
        if (!written) throw new Error("Progress edit refused");
        const after: Record<string, unknown> =
          JSON.parse(data.get(PROGRESS_KEY) ?? "{}").entries ?? {};
        const backups: Record<string, { raw: unknown }> = JSON.parse(data.get(BACKUP_KEY) ?? "{}");
        observe("stored", {
          marks: Object.keys(after)
            .filter((k) => JSON.stringify(after[k]) === JSON.stringify(MARK))
            .sort(),
          unreadable: Object.fromEntries(
            Object.entries(after).filter(([, v]) => JSON.stringify(v) !== JSON.stringify(MARK)),
          ),
          backups: Object.fromEntries(Object.entries(backups).map(([k, v]) => [k, v.raw])),
        });
      }
    } finally {
      unmount();
      registry.dispose();
    }
  },
  check: (_h, observations, expected) => {
    const states = observations
      .filter((o) => o.checkpoint === "stored")
      .map((o) => o.value as State);
    return (
      differs(
        "stored",
        "L3 unreadable entries",
        states.map((s) => s.unreadable),
        expected.map((e) => e.unreadable),
      ) ??
      differs(
        "stored",
        "L3 unreadable entries",
        states.map((s) => s.backups),
        expected.map((e) => e.backups),
      ) ??
      differs(
        "stored",
        "L5 marks and Reset",
        states.map((s) => s.marks),
        expected.map((e) => e.marks),
      ) ??
      pass
    );
  },
  calibrations: [
    {
      // The bug e55b84a0 fixed: the mark leaves the unreadable entry, and no backup is written.
      name: "a mark that keeps the unreadable entry",
      law: "L3 unreadable entries",
      history: { constructed: "mark the key whose entry is unreadable" },
      corrupt: (trace) => {
        let first = true;
        return trace.map((o) => {
          if (o.checkpoint !== "stored" || !first) return o;
          first = false;
          const state = o.value as State;
          return {
            ...o,
            value: {
              ...state,
              unreadable: { ...state.unreadable, "feature:a": JUNK[0] },
              backups: {},
            },
          };
        });
      },
    },
    {
      name: "a reset that keeps a mark",
      law: "L5 marks and Reset",
      history: { constructed: "reset over an unreadable entry" },
      corrupt: (trace) => {
        let first = true;
        return trace.map((o) => {
          if (o.checkpoint !== "stored" || !first) return o;
          first = false;
          return { ...o, value: { ...(o.value as State), marks: ["feature:b"] } };
        });
      },
    },
  ],
});
