import { BrowserWorker } from "@effect/platform-browser";
import { Context, Effect, Fiber, Layer, Semaphore } from "effect";
import { RpcClient } from "effect/rpc";
import type { CorruptSave, SaveSnapshot, UnsupportedSaveVersion } from "../data/schema.ts";
import { SaveRpcs } from "./rpc.ts";

export class SaveDecoder extends Context.Service<
  SaveDecoder,
  {
    // One decode runs at a time. Interrupting a caller drops its result without stopping the
    // worker, so a started decode always finishes before the next one begins.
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
          yield* restore(Semaphore.take(permit, 1));
          const call = yield* client.DecodeSave({ bytes }).pipe(
            Effect.catchTag("RpcClientError", (error) => Effect.die(error)),
            Effect.ensuring(Semaphore.release(permit, 1)),
            Effect.forkIn(scope),
          );
          return yield* restore(Fiber.join(call));
        }),
      );
    return SaveDecoder.of({ decode });
  }),
);

// The worker is our own, so failing to start it is a defect, not an error a caller handles.
export const SaveDecoderLive = SaveDecoderClient.pipe(
  Layer.provide(RpcClient.layerProtocolWorker({ size: 1 })),
  Layer.provide(
    BrowserWorker.layer(
      () => new Worker(new URL("./decoder.worker.ts", import.meta.url), { type: "module" }),
    ),
  ),
  Layer.orDie,
);
