/**
 * How many images are encoded at a time: the size of libuv's thread pool,
 * `UV_THREADPOOL_SIZE` or its default of 4. sharp encodes on that pool, so a
 * larger number would only keep more decoded images waiting for a thread. Read
 * on each call, because the command sets the variable in its body.
 */
export function encodesInFlight(): number {
  const size = Number(process.env.UV_THREADPOOL_SIZE);
  return Number.isInteger(size) && size > 0 ? size : 4;
}

/**
 * Runs `run` on each of `items`, `limit` at a time. After a failure no new
 * item starts; the first failure is thrown once the running ones end, so
 * nothing is still writing when the caller sees it.
 */
export async function forEachLimited<T>(
  items: ReadonlyArray<T>,
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failure: { readonly error: unknown } | undefined;
  const worker = async (): Promise<void> => {
    while (failure === undefined && next < items.length) {
      const item = items[next]!;
      next++;
      try {
        await run(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure !== undefined) {
    throw failure.error;
  }
}
