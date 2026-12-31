import { Effect, Record, Schema } from "effect";
import { largeFiles, type Decode, type Decoded } from "./manifest-files.ts";
import { askWorker } from "./worker-request.ts";

// Let the region validators race the data. Offline or late imports leave the schema decoder in place.
let fastDecodeJson: typeof import("./fast-validate.ts").fastDecodeJson | undefined;
export async function prepareRegionDecoders(): Promise<void> {
  fastDecodeJson ??= (await import("./fast-validate.ts")).fastDecodeJson;
}

// Keep the validated search JSON for the index worker only while its file is reachable.
const searchJson = new WeakMap<object, string>();
export const validatedSearchJson = (file: object) => searchJson.get(file);
const compiledDecoders = new WeakMap<
  Schema.ConstraintDecoder<unknown>,
  (text: string) => Effect.Effect<unknown, unknown>
>();
let worker: Worker | undefined;
let pending = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function decodeInline<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  text: string,
): Effect.Effect<S["Type"], string> {
  let run = compiledDecoders.get(schema);
  if (run === undefined) {
    run = Schema.decodeEffect(Schema.fromJsonString(schema));
    compiledDecoders.set(schema, run);
  }
  return run(text).pipe(Effect.mapError(String)) as Effect.Effect<S["Type"], string>;
}

async function decode(request: Decode): Promise<Decoded> {
  if (!worker) {
    worker = new Worker(new URL("./manifest.worker.ts", import.meta.url), { type: "module" });
    worker.onerror = (event) => {
      event.preventDefault();
      worker?.terminate();
      worker = undefined;
    };
  }
  const target = worker;
  clearTimeout(timer);
  pending++;
  try {
    return await askWorker<Decoded>(target, request);
  } finally {
    if (--pending === 0)
      timer = setTimeout(() => {
        worker?.terminate();
        worker = undefined;
      }, 30000);
  }
}

export function decodeManifest<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  text: string,
): Effect.Effect<S["Type"], string> {
  const inline = Effect.suspend(() => {
    const fast = fastDecodeJson?.(schema, text);
    return fast !== undefined ? Effect.succeed(fast as S["Type"]) : decodeInline(schema, text);
  });
  // For small responses the worker round trip costs more than validating in place.
  if (text.length < 512 * 1024 || typeof Worker === "undefined") return inline;
  const file = Record.keys(largeFiles).find((key) => Object.is(largeFiles[key], schema));
  if (file === undefined) return inline;
  return Effect.promise(() => decode({ file, text }).catch(() => undefined)).pipe(
    Effect.flatMap((result) => {
      if (result === undefined) return inline;
      if ("issue" in result) return Effect.fail(result.issue);
      // These schemas produce plain JSON. Chromium parses it faster than it clones the object tree.
      const value: S["Type"] = JSON.parse(result.json);
      if (file === "SearchFile" && typeof value === "object" && value !== null)
        searchJson.set(value, result.json);
      return Effect.succeed(value);
    }),
  );
}
