import { Cause, Effect, Exit, Fiber, ManagedRuntime } from "effect";
import { afterAll, describe, expect, test, vi } from "vitest";
import { joinSave } from "../../src/saves/join-worker.ts";
import { joinSnapshot, type SaveJoinIndex } from "../../src/saves/progress.ts";
import { decodeSave } from "../../src/saves/decode.ts";
import {
  SPAWN_LIMIT,
  SaveDecoder,
  SaveDecoderLive,
  decoderLayer,
} from "../../src/saves/decoder-client.ts";
import { FIXTURE_SAVE, fixtureSaves, writeSave } from "../../tools/fixtures/save.ts";

// The same bytes `pnpm data:fixtures` writes under .fixture-game/saves/, built in the page.
const FIXTURES = new Map(fixtureSaves().map(({ name, bytes }) => [name, bytes]));

// A fresh copy each time, since a decode transfers the buffer away.
const fixture = (name: string): Uint8Array<ArrayBuffer> => {
  const bytes = FIXTURES.get(name);
  if (bytes === undefined) throw new Error(`no fixture save ${name}`);
  return new Uint8Array(bytes);
};

// Counts the Workers a layer creates and terminates.
const counted = (make: () => Worker) => {
  const workers = { created: 0, terminated: 0, make: (): Worker => worker() };
  const worker = () => {
    const created = make();
    workers.created += 1;
    const terminate = created.terminate.bind(created);
    created.terminate = () => {
      workers.terminated += 1;
      terminate();
    };
    return created;
  };
  return workers;
};

const expected = (name: string) => {
  const result = decodeSave(fixture(name));
  if (result._tag !== "Decoded") throw new Error(`${name} does not decode`);
  return result.snapshot;
};

const runtime = ManagedRuntime.make(SaveDecoderLive);
afterAll(() => runtime.dispose());

const decode = (bytes: Uint8Array<ArrayBuffer>) =>
  runtime.runPromise(Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(bytes)));
const decodeError = (bytes: Uint8Array<ArrayBuffer>) =>
  runtime.runPromise(Effect.flatMap(SaveDecoder, (decoder) => Effect.flip(decoder.decode(bytes))));

// Booting a worker and a decode take 0.1 s alone, which a loaded run stretches past the default 5 s.
describe("the decoder worker", { timeout: 30_000 }, () => {
  test("returns the snapshot of a save", async () => {
    await expect(decode(fixture("fixture-68.sav"))).resolves.toEqual(expected("fixture-68.sav"));
  });

  test("returns a partial snapshot without filling in the journal", async () => {
    const bytes = writeSave({
      ...FIXTURE_SAVE,
      fault: { _tag: "ListSize", list: "journal", size: 0 },
    });
    const snapshot = await decode(new Uint8Array(bytes));
    expect(snapshot.unread).toEqual([{ part: "journal", reason: "damaged" }]);
    expect(snapshot).not.toHaveProperty("journal");
    expect(snapshot.trackedQuest).toBe(FIXTURE_SAVE.trackedQuest);
  });

  test("reports version 65 as UnsupportedSaveVersion", async () => {
    const error = await decodeError(
      new Uint8Array(writeSave({ ...FIXTURE_SAVE, saveVersion: 65 })),
    );
    expect(error).toMatchObject({
      _tag: "UnsupportedSaveVersion",
      saveVersion: 65,
      gameVersion: 29,
    });
  });

  test("reports a save from a newer game as SaveFromNewerGame", async () => {
    const error = await decodeError(fixture("fixture-newer-game.sav"));
    expect(error).toMatchObject({ _tag: "SaveFromNewerGame", saveVersion: 68, gameVersion: 30 });
    expect(error).toHaveProperty("reason");
  });

  test("reports a truncated file as CorruptSave with truncated", async () => {
    const error = await decodeError(fixture("fixture-truncated.sav"));
    expect(error).toMatchObject({ _tag: "CorruptSave", truncated: true });
  });

  test("a save transfers to the worker and closing the decoder releases it", async () => {
    const workers = counted(
      () =>
        new Worker(new URL("../../src/saves/decoder.worker.ts", import.meta.url), {
          type: "module",
        }),
    );
    const own = ManagedRuntime.make(decoderLayer(workers.make));
    const bytes = fixture("fixture-66.sav");
    const snapshot = await own.runPromise(
      Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(bytes)),
    );
    expect(snapshot).toEqual(expected("fixture-66.sav"));
    expect(bytes.buffer.byteLength).toBe(0);
    expect([workers.created, workers.terminated]).toEqual([1, 0]);
    await own.dispose();
    expect([workers.created, workers.terminated]).toEqual([1, 1]);
  });

  test("turns a worker that fails to load into a defect and stops respawning it", async () => {
    const url = URL.createObjectURL(
      new Blob(["throw new Error('boom');"], { type: "text/javascript" }),
    );
    const workers = counted(() => new Worker(url));
    const broken = ManagedRuntime.make(decoderLayer(workers.make));
    const exit = await broken.runPromiseExit(
      Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(fixture("fixture-68.sav"))),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.hasFails(exit.cause)).toBe(false);
      expect(Cause.squash(exit.cause)).toMatchObject({ _tag: "RpcClientError" });
    }
    // The pool retries every second. The spawn past the limit terminates the last Worker and
    // creates none.
    await vi.waitFor(() => expect(workers.created).toBe(SPAWN_LIMIT), { timeout: 8000 });
    await vi.waitFor(() => expect(workers.terminated).toBe(SPAWN_LIMIT), { timeout: 8000 });
    expect([workers.created, workers.terminated]).toEqual([SPAWN_LIMIT, SPAWN_LIMIT]);
    await broken.dispose();
    URL.revokeObjectURL(url);
  }, 15_000);
});

describe("one decode at a time", { timeout: 30_000 }, () => {
  const channel = new BroadcastChannel("atlas-decoder-gate");
  const events: Array<string> = [];
  channel.addEventListener("message", (event: MessageEvent<{ event: string; size: number }>) => {
    events.push(`${event.data.event} ${event.data.size}`);
  });
  const open = () => channel.postMessage("open");
  const gated = ManagedRuntime.make(
    decoderLayer(
      () => new Worker(new URL("./gated-decoder.worker.ts", import.meta.url), { type: "module" }),
    ),
  );
  const decodeGated = (bytes: Uint8Array<ArrayBuffer>) =>
    gated.runPromise(Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(bytes)));
  // The decoder forks its request on the caller's dispatcher. Flush that start so the child
  // reaches the permit before we inspect the buffer or interrupt the caller.
  const queueDecode = (bytes: Uint8Array<ArrayBuffer>) =>
    gated.runFork(Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(bytes)));
  // The gated worker boots on its first request, which a loaded run stretches past waitFor's
  // default second; a test that gives up there leaves its calls pending for the dispose to interrupt.
  const EVENT = { timeout: 15_000 };
  afterAll(() => {
    channel.close();
    return gated.dispose();
  });

  const first = () => fixture("fixture-68.sav");
  const second = () => fixture("fixture-64.sav");
  const [A, B] = [first().length, second().length];

  test("starts the second decode only after the first finishes", async () => {
    expect(A).not.toBe(B);
    events.length = 0;
    const a = decodeGated(first());
    const bBytes = second();
    const b = queueDecode(bBytes);
    await vi.waitFor(() => expect(events).toEqual([`start ${A}`]), EVENT);
    b.currentDispatcher.flush();
    expect(events).toEqual([`start ${A}`]);
    expect(bBytes.byteLength).toBeGreaterThan(0);
    open();
    expect((await a).playthrough).toBe("0123456789abcdef");
    await vi.waitFor(() => expect(events).toEqual([`start ${A}`, `end ${A}`, `start ${B}`]), EVENT);
    open();
    expect((await gated.runPromise(Fiber.join(b))).saveVersion).toBe(64);
    // The channel and the RPC reply are separate queues, so "end" may land after the result.
    await vi.waitFor(
      () => expect(events).toEqual([`start ${A}`, `end ${A}`, `start ${B}`, `end ${B}`]),
      EVENT,
    );
  });

  test("drops an interrupted call's result, and the next call waits for its decode", async () => {
    events.length = 0;
    const stale = gated.runFork(Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(first())));
    await vi.waitFor(() => expect(events).toEqual([`start ${A}`]), EVENT);
    // The interrupt returns at once: the decode already sent is left to finish.
    await gated.runPromise(Fiber.interrupt(stale));
    const bBytes = second();
    const b = queueDecode(bBytes);
    b.currentDispatcher.flush();
    expect(events).toEqual([`start ${A}`]);
    expect(bBytes.byteLength).toBeGreaterThan(0);
    open();
    await vi.waitFor(() => expect(events).toEqual([`start ${A}`, `end ${A}`, `start ${B}`]), EVENT);
    open();
    expect((await gated.runPromise(Fiber.join(b))).saveVersion).toBe(64);
    const staleExit = await gated.runPromise(Fiber.await(stale));
    expect(Exit.hasInterrupts(staleExit)).toBe(true);
    // "end" can land after the result; a late one would leak into the next test's events.
    await vi.waitFor(() => expect(events).toContain(`end ${B}`), EVENT);
  });

  test("never sends a call interrupted while it waits for the decode before it", async () => {
    events.length = 0;
    const a = decodeGated(first());
    await vi.waitFor(() => expect(events).toEqual([`start ${A}`]), EVENT);
    const queuedBytes = fixture("fixture-66.sav");
    const queued = queueDecode(queuedBytes);
    queued.currentDispatcher.flush();
    expect(queuedBytes.byteLength).toBeGreaterThan(0);
    await gated.runPromise(Fiber.interrupt(queued));
    const b = decodeGated(second());
    open();
    await a;
    await vi.waitFor(() => expect(events).toEqual([`start ${A}`, `end ${A}`, `start ${B}`]), EVENT);
    open();
    expect((await b).saveVersion).toBe(64);
    expect(queuedBytes.byteLength).toBeGreaterThan(0);
    // "end" can land after the result; a late one would leak into the next test's events.
    await vi.waitFor(() => expect(events).toContain(`end ${B}`), EVENT);
  });
});

test("large saves give the same progress even if the worker fails or is blocked", async () => {
  const snapshot = {
    ...expected("fixture-68.sav"),
    journal: Array.from({ length: 56000 }, (_, i) => ({
      guid: String(i),
      ...(i % 4 === 0 ? {} : { parent: String(i - 1) }),
      status: "active" as const,
    })),
    opened: ["one", "two", "missing"],
    facts: ["chest_opened"],
  };
  const index: SaveJoinIndex = {
    featuresByTag: new Map(),
    containersByFact: new Map([["chest_opened", "container:chest"]]),
    factOnly: new Set(["container:chest"]),
    containersByTag: new Map([
      ["one", "container:one"],
      ["two", "container:two"],
    ]),
    herbsByTag: new Map(),
    quests: new Set(),
    objectives: new Set(),
    cardsByIndex: new Map(),
    regionsByWorld: new Map(),
    untracked: new Set(),
    evidence: (key) => key !== "container:two",
  };
  const label = { file: "test", size: 1, modified: 2, kind: "manual" } as const;
  const result = await Effect.runPromise(joinSave(snapshot, label, index, "test", 3));
  expect(result.entries["container:chest"]).toBe("completed");
  expect(result).toEqual(joinSnapshot(snapshot, label, index, "test", 3));
  const { journal: _, ...rest } = snapshot;
  const partial = {
    ...rest,
    unread: [{ part: "journal", reason: "damaged" }] as const,
    facts: Array<string>(8192).fill("chest_opened"),
  };
  expect(await Effect.runPromise(joinSave(partial, label, index, "test", 3))).toEqual(
    joinSnapshot(partial, label, index, "test", 3),
  );
  const broken = URL.createObjectURL(
    new Blob(["throw Error('load failed')"], { type: "text/javascript" }),
  );
  const NativeWorker = Worker;
  try {
    vi.stubGlobal(
      "Worker",
      class extends NativeWorker {
        constructor() {
          super(broken);
        }
      },
    );
    expect(await Effect.runPromise(joinSave(snapshot, label, index, "test", 3))).toEqual(result);
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("blocked");
        }
      },
    );
    expect(await Effect.runPromise(joinSave(snapshot, label, index, "test", 3))).toEqual(result);
    const defect = new Error("broken evidence");
    const exit = await Effect.runPromiseExit(
      joinSave(
        snapshot,
        label,
        {
          ...index,
          evidence: () => {
            throw defect;
          },
        },
        "test",
        3,
      ),
    );
    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect);
  } finally {
    vi.unstubAllGlobals();
    URL.revokeObjectURL(broken);
  }
}, 30000);
