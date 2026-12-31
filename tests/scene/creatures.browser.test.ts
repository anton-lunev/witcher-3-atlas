import { expect, test, vi } from "vitest";
import { createCreatures, groupCreatures } from "../../src/scene/creatures.ts";

const wolf = { entry: "wolf", id: "first", x: 40, y: -50, z: 1 };
const other = { ...wolf, entry: "grey", id: "second", x: 80 };

test("spawns share a batch by mesh, retain a stable heading and ignore unavailable models", () => {
  const index = new Map([
    ["wolf", "body"],
    ["grey", "body"],
  ]);
  const batch = groupCreatures(
    [wolf, other, wolf, { ...wolf, id: "third", entry: "absent" }],
    index,
  );
  expect(batch.size).toBe(1);
  expect(batch.get("body")).toEqual([
    ...groupCreatures([wolf], index).get("body")!,
    ...groupCreatures([other], index).get("body")!,
  ]);
});

test("optional creature packs load once per visible species and missing ones leave pins alone", async () => {
  const gl = document.createElement("canvas").getContext("webgl2")!;
  const stop = new AbortController();
  const file = "creature.1234567890abcdef.bin";
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ wolf: file, grey: file, unsafe: "../unknown.bin" }))
    .mockResolvedValue(new Response(null, { status: 404 }));
  try {
    const layer = await createCreatures(gl, "/scenes/example/scene.json", stop.signal, () => {});
    layer.update([{ ...wolf, entry: "unsafe" }]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    layer.update([wolf, other]);
    layer.update([]);
    layer.update([other]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1]![0]).toEqual(new URL("/scenes/creatures/" + file, location.href));
    expect(layer.height("wolf")).toBeUndefined();
  } finally {
    stop.abort();
    fetcher.mockRestore();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
});
