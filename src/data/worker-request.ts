// A port per call keeps concurrent replies paired without retaining a global request table.
export async function askWorker<A>(worker: Worker, request: unknown): Promise<A> {
  const { port1, port2 } = new MessageChannel();
  const listeners = new AbortController();
  try {
    return await new Promise<A>((resolve, reject) => {
      worker.addEventListener("error", reject, { signal: listeners.signal });
      port1.onmessageerror = reject;
      port1.onmessage = ({ data }: MessageEvent<A>) => resolve(data);
      worker.postMessage(request, [port2]);
    });
  } finally {
    port1.close();
    listeners.abort();
  }
}
