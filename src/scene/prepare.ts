import { askWorker } from "../data/worker-request.ts";
import { meshLevels } from "./detail.ts";
import { decodeLibrary, librarySections, type Model } from "./library.ts";
import type { Pack } from "./pack.ts";

type Mesh = ReturnType<typeof meshLevels>;
const ready = new WeakMap<Model, Mesh>();
// Medium props repeat across the city. Only the close-up tier skips distance levels.
const distant = ({ tier }: Model) => tier !== 2;

export function uploadLevels(model: Model, order: Uint16Array, wet: number, enabled: boolean) {
  const mesh = ready.get(model);
  ready.delete(model);
  if (mesh && !wet) return mesh;
  return meshLevels(model.vertices, order, wet, enabled && !model.preview && distant(model));
}

// Overlap the city's index generation with texture decoding. Originals stay available for context recovery.
export class CityLibraries {
  readonly #workers: Worker[] = [];
  readonly #libraries = new WeakMap<Pack, Promise<ReadonlyArray<Model>>>();
  #next = 0;
  #pending = 0;
  #idle: ReturnType<typeof setTimeout> | undefined;
  readonly #stop = new AbortController();

  constructor(signal: AbortSignal) {
    signal.addEventListener("abort", () => this.close(), { once: true });
  }

  read(pack: Pack, count: number) {
    const known = this.#libraries.get(pack);
    if (known) return known;
    const pending = this.#prepare(librarySections(pack, count));
    this.#libraries.set(pack, pending);
    return pending;
  }

  async #prepare(sections: ReturnType<typeof librarySections>) {
    if (!sections.count || this.#stop.signal.aborted) return decodeLibrary(sections);
    clearTimeout(this.#idle);
    this.#pending++;
    try {
      const slot =
        this.#next++ % Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
      const worker = (this.#workers[slot] ??= new Worker(
        new URL("./detail.worker.ts", import.meta.url),
        { type: "module" },
      ));
      const { models, meshes } = await askWorker<{
        models: ReadonlyArray<Model>;
        meshes: Map<number, Mesh>;
      }>(worker, sections, this.#stop.signal);
      for (const [i, mesh] of meshes) ready.set(models[i]!, mesh);
      return models;
    } catch {
      // Worker restrictions leave the synchronous upload path intact.
      this.close();
      return decodeLibrary(sections);
    } finally {
      // A close view can leave most of the city unloaded indefinitely. Reuse workers across bursts.
      if (--this.#pending === 0 && !this.#stop.signal.aborted)
        this.#idle = setTimeout(() => this.#release(), 2000);
    }
  }

  close() {
    clearTimeout(this.#idle);
    this.#stop.abort();
    this.#release();
  }

  #release() {
    for (const worker of this.#workers) worker.terminate();
    this.#workers.length = 0;
  }
}
