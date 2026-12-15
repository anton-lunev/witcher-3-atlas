import Feature, { type FeatureLike } from "ol/Feature";
import type { FrameState } from "ol/Map";
import type ExecutorGroup from "ol/render/canvas/ExecutorGroup";
import CanvasInstruction from "ol/render/canvas/Instruction";
import RenderFeature from "ol/render/Feature";
import CanvasVectorLayerRenderer from "ol/renderer/canvas/VectorLayer";
import type { Transform } from "ol/transform";
import ViewHint from "ol/ViewHint";

interface FastPin {
  readonly feature: FeatureLike;
  readonly x: number;
  readonly y: number;
  readonly image: HTMLCanvasElement | HTMLImageElement;
  readonly originX: number;
  readonly originY: number;
  readonly width: number;
  readonly height: number;
  readonly sx: number;
  readonly sy: number;
  readonly ax: number;
  readonly ay: number;
  readonly opacity: number;
}

interface ExecutorLike {
  readonly coordinates?: ReadonlyArray<number>;
  readonly instructions?: ReadonlyArray<ReadonlyArray<unknown>>;
}

interface ExecutorGroupLike {
  readonly executorsByZIndex_?: Record<string, Record<string, ExecutorLike>>;
}

interface PendingDraw {
  readonly frameIndex: number;
  readonly pins: ReadonlyArray<FastPin>;
  readonly transform: Transform;
  readonly snapToPixel: boolean;
}

const compiledPins = new WeakMap<ExecutorGroup, ReadonlyArray<FastPin> | null>();

function isFeature(value: unknown): value is FeatureLike {
  return value instanceof Feature || value instanceof RenderFeature;
}

function isDrawableImage(value: unknown): value is HTMLCanvasElement | HTMLImageElement {
  return value instanceof HTMLCanvasElement || value instanceof HTMLImageElement;
}

function isPositiveScale(value: unknown): value is readonly [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    value[0] >= 0 &&
    value[1] >= 0
  );
}

// OpenLayers 10.11.0 ExecutorGroup internals: extract flat upright point-image blits, or null
// whenever a replay has non-Image builders, rotation, flip, or label backgrounds.
function compileFastPins(executorGroup: ExecutorGroup): ReadonlyArray<FastPin> | null {
  const byZIndex = (executorGroup as unknown as ExecutorGroupLike).executorsByZIndex_;
  if (byZIndex === undefined) return null;
  const zs = Object.keys(byZIndex)
    .map(Number)
    .sort((a, b) => a - b);
  const pins: Array<FastPin> = [];
  for (const z of zs) {
    const replays = byZIndex[z.toString()];
    if (replays === undefined) continue;
    for (const [builderType, executor] of Object.entries(replays)) {
      if (builderType !== "Image") return null;
      const { coordinates, instructions } = executor;
      if (coordinates === undefined || instructions === undefined) return null;
      let feature: FeatureLike | undefined;
      for (const instruction of instructions) {
        const opcode = instruction[0];
        if (opcode === CanvasInstruction.BEGIN_GEOMETRY) {
          const begun = instruction[1];
          if (!isFeature(begun)) return null;
          feature = begun;
          continue;
        }
        if (opcode === CanvasInstruction.END_GEOMETRY) continue;
        if (feature === undefined) return null;
        if (opcode !== CanvasInstruction.DRAW_IMAGE || instruction.length > 17) return null;
        const d = instruction[1];
        const dd = instruction[2];
        const image = instruction[3];
        const anchorX = instruction[4];
        const anchorY = instruction[5];
        const height = instruction[6];
        const opacity = instruction[7];
        const originX = instruction[8];
        const originY = instruction[9];
        const rotation = instruction[11];
        const scale = instruction[12];
        const width = instruction[13];
        if (
          typeof d !== "number" ||
          typeof dd !== "number" ||
          !isDrawableImage(image) ||
          typeof anchorX !== "number" ||
          typeof anchorY !== "number" ||
          typeof height !== "number" ||
          typeof opacity !== "number" ||
          typeof originX !== "number" ||
          typeof originY !== "number" ||
          rotation !== 0 ||
          !isPositiveScale(scale) ||
          typeof width !== "number"
        ) {
          return null;
        }
        const [sx, sy] = scale;
        const ax = anchorX * sx;
        const ay = anchorY * sy;
        for (let k = d; k < dd; k += 2) {
          const x = coordinates[k];
          const y = coordinates[k + 1];
          if (x === undefined || y === undefined) return null;
          pins.push({
            feature,
            x,
            y,
            image,
            originX,
            originY,
            width,
            height,
            sx,
            sy,
            ax,
            ay,
            opacity,
          });
        }
      }
    }
  }
  return pins;
}

function fastPinsOf(executorGroup: ExecutorGroup): ReadonlyArray<FastPin> | null {
  const cached = compiledPins.get(executorGroup);
  if (cached !== undefined) return cached;
  const compiled = compileFastPins(executorGroup);
  compiledPins.set(executorGroup, compiled);
  return compiled;
}

function drawFastPins(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  pins: ReadonlyArray<FastPin>,
  transform: Transform,
  snapToPixel: boolean,
): void {
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transform;
  const baseAlpha = ctx.globalAlpha;
  let currentAlpha = baseAlpha;
  for (let i = 0; i < pins.length; ++i) {
    const pin = pins[i];
    // OpenLayers skips a feature whose geometry went since the build.
    if (pin === undefined || !pin.feature.getGeometry()) continue;
    // The image's size is read at each draw, as OpenLayers' executor reads it.
    const { image, originX, originY, width, height } = pin;
    const w = width + originX > image.width ? image.width - originX : width;
    const h = height + originY > image.height ? image.height - originY : height;
    const dw = w * pin.sx;
    const dh = h * pin.sy;
    const boxX = a * pin.x + c * pin.y + e - pin.ax;
    const boxY = b * pin.x + d * pin.y + f - pin.ay;
    if (boxX > canvasW || boxX + dw < 0 || boxY > canvasH || boxY + dh < 0) continue;
    const nextAlpha = pin.opacity === 1 ? baseAlpha : baseAlpha * pin.opacity;
    if (nextAlpha !== currentAlpha) {
      ctx.globalAlpha = nextAlpha;
      currentAlpha = nextAlpha;
    }
    const dx = snapToPixel ? Math.round(boxX) : boxX;
    const dy = snapToPixel ? Math.round(boxY) : boxY;
    ctx.drawImage(image, originX, originY, w, h, dx, dy, dw, dh);
  }
  if (currentAlpha !== baseAlpha) ctx.globalAlpha = baseAlpha;
}

// Bypasses OpenLayers' ZIndexContext Proxy and per-pin save/restore when a non-decluttered
// layer only draws upright point icons, while keeping deferred draw order and hit detection.
export class FastPinRenderer extends CanvasVectorLayerRenderer {
  #pending: PendingDraw | undefined;

  override renderWorlds(
    executorGroup: ExecutorGroup,
    frameState: FrameState,
    declutterable?: boolean,
  ): void {
    this.#pending = undefined;
    const layer = this.getLayer();
    const source = layer.getSource();
    const { viewState, viewHints } = frameState;
    const { projection, rotation } = viewState;
    const canFastDraw =
      declutterable === undefined &&
      rotation === 0 &&
      this.context !== null &&
      !(
        frameState.layerStatesArray[frameState.layerIndex]?.extent !== undefined && this.clipping
      ) &&
      !(source !== null && source.getWrapX() && projection.canWrapX());
    const pins = canFastDraw ? fastPinsOf(executorGroup) : null;
    if (pins === null || this.context === null) {
      super.renderWorlds(executorGroup, frameState, declutterable);
      return;
    }
    const { width, height } = this.context.canvas;
    const snapToPixel = !(
      (viewHints[ViewHint.ANIMATING] ?? 0) > 0 || (viewHints[ViewHint.INTERACTING] ?? 0) > 0
    );
    const transform = this.getRenderTransform(
      viewState.center,
      viewState.resolution,
      0,
      frameState.pixelRatio,
      width,
      height,
      0,
    );
    if (frameState.declutter) {
      this.#pending = {
        frameIndex: frameState.index,
        pins,
        transform: transform.slice(0),
        snapToPixel,
      };
      return;
    }
    drawFastPins(this.context, pins, transform, snapToPixel);
  }

  override renderDeferredInternal(frameState: FrameState): void {
    const pending = this.#pending;
    this.#pending = undefined;
    if (pending !== undefined && pending.frameIndex === frameState.index && this.context !== null) {
      drawFastPins(this.context, pending.pins, pending.transform, pending.snapToPixel);
    }
    super.renderDeferredInternal(frameState);
  }
}
