import { afterEach, expect, test, vi } from "vitest";
import { mipBytes, type GpuTexture, type TexelSource } from "../../src/map/gl/backend.ts";
import { type Need, PLAN_BUDGET_BYTES, PlanTextures } from "../../src/map/gl/plan-textures.ts";
import { WebGl2Backend } from "../../src/map/gl/webgl2.ts";

afterEach(() => vi.restoreAllMocks());

function cache() {
  const changed = vi.fn();
  let allocated = 0;
  let uploaded = 0;
  const uploads = vi.fn(
    (texture: GpuTexture, _source: TexelSource, _first: number, rows: number) => {
      uploaded += texture.width * rows;
      expect(uploaded).toBeLessThanOrEqual(1024 * 1024);
    },
  );
  const textures = new PlanTextures(
    {
      createTexture: (width, height) => {
        const bytes = mipBytes(width, height);
        allocated += bytes;
        expect(allocated).toBeLessThanOrEqual(PLAN_BUDGET_BYTES);
        return { width, height, bytes };
      },
      deleteTexture: ({ bytes }) => {
        allocated -= bytes;
      },
      uploadRows: uploads,
    },
    changed,
  );
  const frame = (sources: string[], size = 32, moving = false) => {
    uploaded = 0;
    const wanted = new Map<string, Need>();
    sources.forEach((src, far) => wanted.set(src, { src, width: size, height: size, far }));
    const busy = textures.frame(wanted, moving);
    expect(textures.stats!().bytes).toBe(allocated);
    return busy;
  };
  return { textures, frame, changed, uploads };
}

const bitmap = () => {
  const canvas = new OffscreenCanvas(1, 1);
  canvas.getContext("2d");
  return canvas.transferToImageBitmap();
};

test("failed requests yield their slots and queued images upload once across frames", async () => {
  const { textures, frame, changed, uploads } = cache();
  const files = ["a", "b", "c", "d", "e", "f", "g"];
  const fetches = vi.spyOn(window, "fetch").mockImplementation(
    async (file) =>
      new Response("", {
        status: files.indexOf(typeof file === "string" ? file : "") < 4 ? 404 : 200,
      }),
  );
  const decode = vi.spyOn(window, "createImageBitmap").mockImplementation(async () => bitmap());
  frame(files, 800);
  await expect.poll(() => changed.mock.calls.length).toBe(4);
  frame(files, 800);
  await expect.poll(() => changed.mock.calls.length).toBe(7);
  expect(frame(files, 800)).toBe(true);
  expect(textures.stats!().textures).toBe(1);
  expect(textures.best("f", 800)).toBeUndefined();
  expect(frame(files, 800)).toBe(false);
  expect(textures.stats!().textures).toBe(3);
  expect(fetches).toHaveBeenCalledTimes(7);
  expect(decode).toHaveBeenCalledTimes(3);
  expect(uploads).toHaveBeenCalledTimes(4);
  textures.release();
  expect(textures.stats!().bytes).toBe(0);
});

test("a departed picture aborts its fetch, closes a late decode and frees a partial upload", async () => {
  const { textures, frame, changed } = cache();
  const fetches = vi.spyOn(window, "fetch").mockResolvedValue(new Response(""));
  let resolve!: (image: ImageBitmap) => void;
  const late = new Promise<ImageBitmap>((done) => {
    resolve = done;
  });
  const decode = vi
    .spyOn(window, "createImageBitmap")
    .mockImplementationOnce(() => late)
    .mockImplementation(async () => bitmap());
  frame(["house"]);
  await expect.poll(() => decode.mock.calls.length).toBe(1);
  frame([]);
  expect(fetches.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  const image = bitmap();
  resolve(image);
  await expect.poll(() => image.width).toBe(0);
  expect(changed).not.toHaveBeenCalled();
  frame(["house"], 2048);
  await expect.poll(() => changed.mock.calls.length).toBe(1);
  expect(frame(["house"], 2048)).toBe(true);
  expect(textures.stats!().bytes).toBeGreaterThan(0);
  expect(textures.best("house", 2048)).toBeUndefined();
  frame([]);
  expect(textures.stats!().bytes).toBe(0);
  expect(fetches).toHaveBeenCalledTimes(1);
});

test("a view larger than the budget still draws every plan, then evicts unused levels before allocation", async () => {
  const { textures, frame, changed } = cache();
  vi.spyOn(window, "fetch").mockImplementation(async () => new Response(""));
  vi.spyOn(window, "createImageBitmap").mockImplementation(async () => bitmap());
  const files = ["a", "b", "c"];
  frame(files, 4096);
  await expect.poll(() => changed.mock.calls.length).toBe(3);
  for (let count = 0; count < 48 && frame(files, 4096); count++) {}
  for (const src of files) expect(textures.best(src, 4096)).toBeDefined();
  expect(textures.stats!().textures).toBe(3);
  frame(["d"], 4096);
  await expect.poll(() => changed.mock.calls.length).toBe(4);
  for (let count = 0; count < 16 && frame(["d"], 4096); count++) {}
  expect(textures.best("d", 4096)?.width).toBe(4096);
  expect(textures.stats!().textures).toBeLessThan(4);
  textures.release();
  expect(textures.stats!().bytes).toBe(0);
});

test("separate row uploads preserve both ends of a non-power-of-two bitmap and its mip chain", async () => {
  const backend = new WebGl2Backend(
    () => {},
    () => {},
  );
  const canvas = new OffscreenCanvas(13, 9);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "red";
  context.fillRect(0, 0, 13, 5);
  context.fillStyle = "blue";
  context.fillRect(0, 5, 13, 4);
  const image = await createImageBitmap(canvas);
  const texture = backend.createTexture(13, 9)!;
  expect(texture.bytes).toBe((13 * 9 + 6 * 4 + 3 * 2 + 1) * 4);
  backend.uploadRows(texture, image, 0, 5);
  backend.uploadRows(texture, image, 5, 4);
  image.close();
  const gl = backend.canvas.getContext("webgl2")!;
  const centre = [0, 0] as const;
  const view = { centre, width: 13, height: 9, rotation: 0, pixelRatio: 1, resolution: 1 };
  backend.draw(view, [
    { texture, centre, width: 13, height: 9, rotation: 0, opacity: 1, snap: true },
  ]);
  const pixel = new Uint8Array(4);
  const colour = (y: number) => {
    gl.readPixels(6, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [...pixel];
  };
  expect(colour(7)).toEqual([255, 0, 0, 255]);
  expect(colour(1)).toEqual([0, 0, 255, 255]);
  expect(gl.getError()).toBe(gl.NO_ERROR);
  backend.deleteTexture(texture);
  backend.dispose();
});
