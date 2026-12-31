import { meshLevels } from "./detail.ts";
import { decodeLibrary } from "./library.ts";

self.onmessage = ({ data, ports }: MessageEvent<Parameters<typeof decodeLibrary>[0]>) => {
  const models = decodeLibrary(data);
  const meshes = new Map<number, ReturnType<typeof meshLevels>>();
  const buffers = new Set<Transferable>();
  for (const [i, { tier, vertices, indices }] of models.entries()) {
    buffers.add(vertices.buffer);
    buffers.add(indices.buffer);
    if (tier === 2 || indices.length < 180) continue;
    const mesh = meshLevels(vertices, indices, 0, true);
    meshes.set(i, mesh);
    // An unreduced mesh shares its index buffer with the original.
    buffers.add(mesh.indices.buffer);
  }
  ports[0]?.postMessage({ models, meshes }, [...buffers]);
};
