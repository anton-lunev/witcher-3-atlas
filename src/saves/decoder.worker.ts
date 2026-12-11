import { BrowserRuntime, BrowserWorkerRunner } from "@effect/platform-browser";
import { Effect, Layer } from "effect";
import { RpcServer } from "effect/rpc";
import { decodeSave } from "./decode.ts";
import { SaveRpcs } from "./rpc.ts";

const Handlers = SaveRpcs.toLayer({
  DecodeSave: ({ bytes }) => {
    const result = decodeSave(bytes);
    return result._tag === "Decoded" ? Effect.succeed(result.snapshot) : Effect.fail(result.error);
  },
});

RpcServer.layer(SaveRpcs).pipe(
  Layer.provide(Handlers),
  Layer.provide(RpcServer.layerProtocolWorkerRunner),
  Layer.provide(BrowserWorkerRunner.layer),
  Layer.launch,
  BrowserRuntime.runMain,
);
