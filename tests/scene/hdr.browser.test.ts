import { afterEach, expect, test, vi } from "vitest";
import { watchHdr } from "../../src/scene/hdr.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function display(high: boolean) {
  const canvas = document.createElement("canvas");
  const host = document.createElement("div");
  host.append(canvas);
  const range = Object.assign(new EventTarget(), { matches: high });
  vi.stubGlobal("matchMedia", () => range);
  const screen = {
    configure: vi.fn(),
    unconfigure: vi.fn(),
    getConfiguration: () => ({ toneMapping: { mode: "extended" } }),
    getCurrentTexture: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    screen as unknown as RenderingContext,
  );
  const copy = vi.fn();
  let lose!: () => void;
  const lost = new Promise<void>((resolve) => {
    lose = resolve;
  });
  const device = Object.assign(new EventTarget(), {
    destroy: vi.fn(),
    lost,
    queue: { copyExternalImageToTexture: copy },
  });
  const requestDevice = vi.fn(async () => device);
  const requestAdapter = vi.fn(async () => ({ requestDevice }));
  vi.stubGlobal("navigator", { gpu: { requestAdapter } });
  const gl = {
    RGBA8: 1,
    RGBA16F: 2,
    drawingBufferFormat: 1,
    drawingBufferStorage(format: number) {
      this.drawingBufferFormat = format;
    },
    getExtension: () => ({}),
    isContextLost: () => false,
  };
  let present: (() => void) | undefined;
  const stop = watchHdr(canvas, gl as unknown as WebGL2RenderingContext, (show) => {
    present = show;
  });
  return {
    canvas,
    host,
    device,
    lose,
    copy,
    requestAdapter,
    stop,
    draw: () => present?.(),
    high(value: boolean) {
      range.matches = value;
      range.dispatchEvent(new Event("change"));
    },
  };
}

test("SDR needs no adapter and a display change keeps the scene canvas", async () => {
  const map = display(false);
  expect(map.requestAdapter).not.toHaveBeenCalled();
  map.high(true);
  await vi.waitFor(() => {
    map.draw();
    expect(map.copy).toHaveBeenCalled();
  });
  expect(map.canvas.parentNode).toBeNull();
  map.high(false);
  expect(map.host.firstChild).toBe(map.canvas);
  expect(map.device.destroy).toHaveBeenCalledOnce();
  map.stop();
  map.high(true);
  expect(map.requestAdapter).toHaveBeenCalledOnce();
});

test("device loss retires the presenter and hands the map back to WebGL", async () => {
  const map = display(true);
  await vi.waitFor(() => {
    map.draw();
    expect(map.copy).toHaveBeenCalled();
  });
  map.lose();
  await map.device.lost;
  expect(map.host.firstChild).toBe(map.canvas);
  map.copy.mockClear();
  map.draw();
  expect(map.copy).not.toHaveBeenCalled();
  map.stop();
});

test("leaving during device creation releases the late device", async () => {
  const map = display(true);
  await Promise.resolve();
  map.stop();
  await vi.waitFor(() => expect(map.device.destroy).toHaveBeenCalledOnce());
  map.draw();
  expect(map.copy).not.toHaveBeenCalled();
});

test("a failed transfer returns to the original canvas", async () => {
  const map = display(true);
  await vi.waitFor(() => {
    map.draw();
    expect(map.copy).toHaveBeenCalled();
  });
  map.copy.mockImplementation(() => {
    throw new Error("GPU unavailable");
  });
  map.draw();
  expect(map.host.firstChild).toBe(map.canvas);
  expect(map.device.destroy).toHaveBeenCalledOnce();
  map.stop();
});
