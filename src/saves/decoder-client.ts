import { BrowserWorker } from "@effect/platform-browser";
import { Context, Effect, Fiber, Layer, Semaphore } from "effect";
import { RpcClient } from "effect/rpc";
import type { CorruptSave, SaveSnapshot, UnsupportedSaveVersion } from "../data/schema.ts";
import { SaveRpcs } from "./rpc.ts";

export class SaveDecoder extends Context.Service<
  SaveDecoder,
  {
    // One decode runs at a time. Interrupting a caller drops its result; a decode already sent
    // still runs to the end before the next one is sent, unless the layer closes first.
    readonly decode: (
      bytes: Uint8Array<ArrayBuffer>,
    ) => Effect.Effect<SaveSnapshot, UnsupportedSaveVersion | CorruptSave>;
  }
>()("atlas/saves/SaveDecoder") {}

export const SaveDecoderClient = Layer.effect(
  SaveDecoder,
  Effect.gen(function* () {
    const client = yield* RpcClient.make(SaveRpcs);
    const scope = yield* Effect.scope;
    const permit = yield* Semaphore.make(1);
    const decode = (bytes: Uint8Array<ArrayBuffer>) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          let sent = false;
          // The permit is taken and released inside the child, so no interrupt of the caller can
          // leak it. The caller cancels the child only while it still waits for the permit.
          const call = yield* Effect.sync(() => {
            sent = true;
          }).pipe(
            Effect.andThen(client.DecodeSave({ bytes })),
            Effect.catchTag("RpcClientError", (error) => Effect.die(error)),
            Semaphore.withPermits(permit, 1),
            Effect.forkIn(scope),
          );
          return yield* restore(Fiber.join(call)).pipe(
            Effect.onInterrupt(() => (sent ? Effect.void : Fiber.interrupt(call))),
          );
        }),
      );
    return SaveDecoder.of({ decode });
  }),
);

// The pool respawns a failed worker every second without end, so spawns past this many throw:
// the waiting decode dies and no further Worker is created (one start and three retries).
export const SPAWN_LIMIT = 4;

// Each respawn and the layer's close terminate the previous Worker, which the pool never does.
export const decoderLayer = (makeWorker: () => Worker) =>
  SaveDecoderClient.pipe(
    Layer.provide(RpcClient.layerProtocolWorker({ size: 1 })),
    Layer.provide(
      Layer.unwrap(
        Effect.gen(function* () {
          let current: Worker | undefined;
          let spawns = 0;
          yield* Effect.addFinalizer(() => Effect.sync(() => current?.terminate()));
          // The pool's retry spawns again under the same id, so the layer counts the spawns itself.
          return BrowserWorker.layer(() => {
            current?.terminate();
            current = undefined;
            if (spawns++ >= SPAWN_LIMIT) {
              throw new Error(`the save decoder worker failed to start ${SPAWN_LIMIT} times`);
            }
            current = makeWorker();
            return current;
          });
        }),
      ),
    ),
    // The worker is our own, so failing to start it is a defect, not an error a caller handles.
    Layer.orDie,
  );

export const SaveDecoderLive = decoderLayer(
  () => new Worker(new URL("./decoder.worker.ts", import.meta.url), { type: "module" }),
);
