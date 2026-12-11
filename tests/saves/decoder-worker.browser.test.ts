import { BrowserWorker } from "@effect/platform-browser";
import { Cause, Effect, Exit, Fiber, Layer, ManagedRuntime } from "effect";
import { RpcClient } from "effect/rpc";
import { afterAll, describe, expect, test } from "vitest";
import { decodeSave } from "../../src/saves/decode.ts";
import { SaveDecoder, SaveDecoderClient, SaveDecoderLive } from "../../src/saves/decoder-client.ts";
import { FIXTURE_SAVE, fixtureSaves, writeSave } from "../../tools/fixtures/save.ts";

// The same bytes `pnpm data:fixtures` writes under .fixture-game/saves/, built in the page.
const FIXTURES = new Map(fixtureSaves().map(({ name, bytes }) => [name, bytes]));

// A fresh copy each time, since a decode transfers the buffer away.
const fixture = (name: string): Uint8Array<ArrayBuffer> => {
  const bytes = FIXTURES.get(name);
  if (bytes === undefined) throw new Error(`no fixture save ${name}`);
  return new Uint8Array(bytes);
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

describe("the decoder worker", () => {
  test("returns the snapshot of a save", async () => {
    await expect(decode(fixture("fixture-68.sav"))).resolves.toEqual(expected("fixture-68.sav"));
  });

  test("reports version 70 as UnsupportedSaveVersion", async () => {
    const error = await decodeError(
      new Uint8Array(writeSave({ ...FIXTURE_SAVE, saveVersion: 70 })),
    );
    expect(error._tag).toBe("UnsupportedSaveVersion");
    expect(error).toMatchObject({ saveVersion: 70, gameVersion: 29 });
  });

  test("reports a truncated file as CorruptSave with truncated", async () => {
    const error = await decodeError(fixture("fixture-truncated.sav"));
    expect(error._tag).toBe("CorruptSave");
    expect(error).toMatchObject({ truncated: true });
  });

  test("transfers the sent buffer instead of copying it", async () => {
    const bytes = fixture("fixture-66.sav");
    expect(bytes.buffer.byteLength).toBeGreaterThan(0);
    await decode(bytes);
    expect(bytes.buffer.byteLength).toBe(0);
    expect(bytes.byteLength).toBe(0);
  });

  test("returns two calls in a row in order", async () => {
    const first = decode(fixture("fixture-68.sav"));
    const second = decode(fixture("fixture-other-playthrough.sav"));
    const results = await Promise.all([first, second]);
    expect(results.map((snapshot) => snapshot.playthrough)).toEqual([
      "0123456789abcdef",
      "fedcba9876543210",
    ]);
  });

  test("drops the result of an interrupted call and decodes the next one", async () => {
    const results = await runtime.runPromise(
      Effect.gen(function* () {
        const decoder = yield* SaveDecoder;
        const stale = yield* Effect.forkChild(decoder.decode(fixture("fixture-68.sav")), {
          startImmediately: true,
        });
        const staleExit = yield* Fiber.interrupt(stale).pipe(Effect.andThen(Fiber.await(stale)));
        const latest = yield* decoder.decode(fixture("fixture-other-playthrough.sav"));
        return { staleExit, latest };
      }),
    );
    expect(Exit.hasInterrupts(results.staleExit)).toBe(true);
    expect(results.latest.playthrough).toBe("fedcba9876543210");
  });

  test("turns a broken worker into a defect, not a typed error", async () => {
    // A worker that signals ready, then throws on the first request.
    const script = "self.postMessage([0]); self.onmessage = () => { throw new Error('boom'); };";
    const url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
    const broken = SaveDecoderClient.pipe(
      Layer.provide(RpcClient.layerProtocolWorker({ size: 1 })),
      Layer.provide(BrowserWorker.layer(() => new Worker(url))),
      Layer.orDie,
    );
    const exit = await Effect.runPromiseExit(
      Effect.flatMap(SaveDecoder, (decoder) => decoder.decode(fixture("fixture-68.sav"))).pipe(
        Effect.provide(broken),
      ),
    );
    URL.revokeObjectURL(url);
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.hasFails(exit.cause)).toBe(false);
      expect(Cause.squash(exit.cause)).toMatchObject({ _tag: "RpcClientError" });
    }
  });
});
