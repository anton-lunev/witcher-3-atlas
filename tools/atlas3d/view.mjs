import { Effect } from "effect";
import { SceneRenderer } from "../../src/scene/renderer.ts";
import { ChunkLoader, openScene } from "../../src/scene/load.ts";
import { frameOf, eyeOf, resolutionAt } from "../../src/scene/camera.ts";

export async function prepare(url) {
  const canvas = document.querySelector("canvas");
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!gl) throw Error("WebGL2 unavailable");
  const assets = await Effect.runPromise(openScene(url));
  const renderer = new SceneRenderer(gl, assets, false);
  const loaded = new Set();
  let failure;
  const loader = new ChunkLoader(assets, url, {
    added: (c) => {
      renderer.add(c);
      loaded.add(c.chunk);
    },
    removed: (c) => {
      renderer.remove(c);
      loaded.delete(c);
    },
    failed: (e) => {
      failure = e;
    },
  });
  const size = [canvas.width, canvas.height];
  window.draw = async ([x, y, distance, turn, tilt]) => {
    const frame = () =>
      frameOf(
        { x, y, resolution: resolutionAt(distance, canvas.height) },
        { turn, tilt },
        size,
        assets.terrain.surface,
      );
    loader.update(eyeOf(frame()));
    const start = performance.now();
    while (loaded.size < assets.manifest.chunks.length) {
      if (failure || performance.now() - start > 45000) throw failure ?? Error("Scene timed out");
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    if (failure) throw failure;
    renderer.draw(frame());
    const err = gl.getError();
    if (err) throw Error("WebGL error " + err);
    return canvas.toDataURL("image/png").split(",")[1];
  };
}
