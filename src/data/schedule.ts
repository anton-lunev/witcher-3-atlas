import { Effect, Schema, Semaphore } from "effect";

// Threshold above which manifest JSON parse and Schema decode yield between steps so concurrent
// full-game files never coalesce into a >50 ms main-thread long task.
export const LARGE_MANIFEST_BYTES = 64 * 1024;

// Upper bound before an idle prefetch runs on a busy page so deferred manifests still warm up.
const IDLE_TIMEOUT_MS = 2000;

interface PrioritizedScheduler {
  readonly yield?: () => Promise<void>;
  readonly postTask?: <A>(
    callback: () => A,
    options?: { readonly priority?: "user-blocking" | "user-visible" | "background" },
  ) => Promise<A>;
}

// Prefers Prioritized Task Scheduling to avoid 4 ms nested-timer clamping and yield cleanly to
// pending user input; falls back to setTimeout where globalThis.scheduler is absent.
export function yieldToMain(): Promise<void> {
  const host = (globalThis as { readonly scheduler?: PrioritizedScheduler }).scheduler;
  if (typeof host?.yield === "function") return host.yield();
  if (typeof host?.postTask === "function") {
    return host.postTask(() => undefined, { priority: "user-visible" });
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

// Runs `callback` during idle time after the next paint (two animation frames), falling back to a
// macrotask timer in environments without requestIdleCallback (Safari, Node).
export function scheduleIdle(callback: () => void): () => void {
  let cancelled = false;
  let frame1: number | undefined;
  let frame2: number | undefined;
  let idleId: number | undefined;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const scheduleAfterPaint = () => {
    if (cancelled) return;
    if (typeof requestIdleCallback === "function") {
      idleId = requestIdleCallback(
        () => {
          idleId = undefined;
          if (!cancelled) callback();
        },
        { timeout: IDLE_TIMEOUT_MS },
      );
    } else {
      timerId = setTimeout(() => {
        timerId = undefined;
        if (!cancelled) callback();
      }, 1);
    }
  };

  if (typeof requestAnimationFrame === "function") {
    frame1 = requestAnimationFrame(() => {
      frame1 = undefined;
      if (cancelled) return;
      frame2 = requestAnimationFrame(() => {
        frame2 = undefined;
        scheduleAfterPaint();
      });
    });
  } else {
    scheduleAfterPaint();
  }

  return () => {
    cancelled = true;
    if (frame1 !== undefined) cancelAnimationFrame(frame1);
    if (frame2 !== undefined) cancelAnimationFrame(frame2);
    if (idleId !== undefined && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(idleId);
    }
    if (timerId !== undefined) clearTimeout(timerId);
  };
}

// Serializes large manifest decodes so cached concurrent fetches run one per task slice.
const decodeGate = Semaphore.makeUnsafe(1);

export const decodeJsonScheduled = <S extends Schema.ConstraintDecoder<unknown>, E>(
  text: string,
  schema: S,
  onError: (issue: string) => E,
): Effect.Effect<S["Type"], E> => {
  if (text.length < LARGE_MANIFEST_BYTES) {
    return Schema.decodeEffect(Schema.fromJsonString(schema))(text).pipe(
      Effect.mapError((issue) => onError(String(issue))),
    );
  }
  return Effect.gen(function* () {
    yield* Effect.promise(yieldToMain);
    const parsed = yield* Effect.try({
      try: (): unknown => JSON.parse(text),
      catch: (cause) => onError(String(cause)),
    });
    yield* Effect.promise(yieldToMain);
    const decoded = yield* Schema.decodeEffect(schema)(parsed).pipe(
      Effect.mapError((issue) => onError(String(issue))),
    );
    // Yield once more so the atom notification and downstream React commit / index build start in
    // a fresh task rather than combining with Schema decode into a >50 ms long task.
    yield* Effect.promise(yieldToMain);
    return decoded;
  }).pipe(Semaphore.withPermit(decodeGate));
};
