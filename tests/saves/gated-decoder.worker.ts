// The decoder worker with a gate: each decode posts "start", waits for one "open" and posts "end"
// on a BroadcastChannel, so a test sees when a decode runs and decides when it finishes.
import { BrowserRuntime, BrowserWorkerRunner } from "@effect/platform-browser";
import { Effect, Layer } from "effect";
import { RpcServer } from "effect/rpc";
import { decodeSave } from "../../src/saves/decode.ts";
import { SaveRpcs } from "../../src/saves/rpc.ts";

const channel = new BroadcastChannel("atlas-decoder-gate");

const opened = Effect.callback<void>((resume) => {
  const onMessage = (event: MessageEvent) => {
    if (event.data !== "open") return;
    channel.removeEventListener("message", onMessage);
    resume(Effect.void);
  };
  channel.addEventListener("message", onMessage);
  return Effect.sync(() => channel.removeEventListener("message", onMessage));
});

const Handlers = SaveRpcs.toLayer({
  DecodeSave: ({ bytes }) =>
    Effect.gen(function* () {
      const size = bytes.length;
      channel.postMessage({ event: "start", size });
      yield* opened;
      const result = decodeSave(bytes);
      channel.postMessage({ event: "end", size });
      return result._tag === "Decoded" ? result.snapshot : yield* result.error;
    }),
});

RpcServer.layer(SaveRpcs).pipe(
  Layer.provide(Handlers),
  Layer.provide(RpcServer.layerProtocolWorkerRunner),
  Layer.provide(BrowserWorkerRunner.layer),
  Layer.launch,
  BrowserRuntime.runMain,
);
