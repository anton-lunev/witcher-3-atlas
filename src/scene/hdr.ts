// These WebGL additions have shipped ahead of the DOM declarations.
interface FloatBuffer extends WebGL2RenderingContext {
  readonly drawingBufferFormat: number;
  drawingBufferStorage(format: number, width: number, height: number): void;
}

export function canPresentHdr(): boolean {
  return (
    !!navigator.gpu &&
    typeof WebGL2RenderingContext !== "undefined" &&
    "drawingBufferStorage" in WebGL2RenderingContext.prototype
  );
}

type Present = () => void;

// Keep the first frame independent of the display adapter and its permissions.
export function watchHdr(
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  change: (present: Present | undefined) => void,
): () => void {
  const range = matchMedia("(dynamic-range: high)");
  const gl = context as FloatBuffer;
  let generation = 0;
  let release: (() => void) | undefined;

  function stop(): void {
    generation++;
    release?.();
    release = undefined;
  }

  async function start(id: number): Promise<void> {
    if (!range.matches || gl.isContextLost() || !gl.getExtension("EXT_color_buffer_float")) return;
    const output = document.createElement("canvas");
    const screen = output.getContext("webgpu") as GPUCanvasContext | null;
    if (!screen?.getConfiguration) return;
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || id !== generation) return;
    const device = await adapter.requestDevice();
    if (id !== generation) {
      device.destroy();
      return;
    }
    const fail = () => {
      if (id !== generation) return;
      stop();
      change(undefined);
    };
    release = () => {
      device.removeEventListener("uncapturederror", fail);
      screen.unconfigure();
      device.destroy();
      output.replaceWith(canvas);
      if (!gl.isContextLost() && gl.drawingBufferFormat === gl.RGBA16F)
        gl.drawingBufferStorage(gl.RGBA8, canvas.width, canvas.height);
    };
    device.addEventListener("uncapturederror", fail);
    void device.lost.then(fail);
    screen.configure({
      device,
      format: "rgba16float",
      colorSpace: "srgb",
      toneMapping: { mode: "extended" },
      usage: 0x10 | 0x02, // RENDER_ATTACHMENT | COPY_DST
    });
    if (screen.getConfiguration()?.toneMapping?.mode !== "extended") return stop();
    gl.drawingBufferStorage(gl.RGBA16F, canvas.width, canvas.height);
    if (gl.drawingBufferFormat !== gl.RGBA16F) return stop();
    change(() => {
      if (id !== generation) return;
      try {
        if (output.width !== canvas.width) output.width = canvas.width;
        if (output.height !== canvas.height) output.height = canvas.height;
        device.queue.copyExternalImageToTexture(
          { source: canvas },
          { texture: screen.getCurrentTexture(), premultipliedAlpha: true },
          [canvas.width, canvas.height],
        );
        if (canvas.parentNode) canvas.replaceWith(output);
      } catch {
        fail();
      }
    });
  }

  function enable(): void {
    const id = generation;
    void start(id).catch(() => {
      if (id === generation) stop();
    });
  }

  function refresh(): void {
    stop();
    change(undefined);
    if (range.matches) enable();
  }

  range.addEventListener("change", refresh);
  canvas.addEventListener("webglcontextlost", stop);
  canvas.addEventListener("webglcontextrestored", refresh);
  if (range.matches) enable();
  return () => {
    range.removeEventListener("change", refresh);
    canvas.removeEventListener("webglcontextlost", stop);
    canvas.removeEventListener("webglcontextrestored", refresh);
    stop();
  };
}
