import { Effect } from "effect";
import { easeOut, inAndOut } from "ol/easing";
import type { Coordinate } from "ol/coordinate";
import DragPan from "ol/interaction/DragPan";
import DragZoom from "ol/interaction/DragZoom";
import type Interaction from "ol/interaction/Interaction";
import KeyboardPan from "ol/interaction/KeyboardPan";
import PinchZoom from "ol/interaction/PinchZoom";
import MapEvent from "ol/MapEvent";
import { unByKey } from "ol/Observable";
import type { SceneChunk } from "../data/scene-schema.ts";
import type { AtlasOlMap } from "../map/atlas-ol-map.ts";
import { MOVE_DURATION_MS } from "../map/motion.ts";
import type { LoadedPart, SceneAssets } from "./assets.ts";
import { distanceAt, type Frame, frameOf, unproject } from "./camera.ts";
import { clampView, roundView, sameView, type SceneView, turned } from "./view.ts";
import { SceneGestures } from "./gestures.ts";
import { ChunkLoader, openScene } from "./load.ts";
import { canPresentHdr, watchHdr } from "./hdr.ts";
import { PinOverlay } from "./pins.ts";
import { compileScene, prepareLandscape, SceneRenderer } from "./renderer.ts";
import { dungeon, fitFloor, floorInView, type Dungeon } from "./dungeon.ts";
import type { Plan } from "../interiors/plans.ts";
import { loadUnderground } from "./underground.ts";
import type { Pack } from "./pack.ts";

export interface SceneOptions {
  readonly map: AtlasOlMap;
  readonly url: string;
  readonly view: SceneView;
  readonly signal: AbortSignal;
  readonly onShown: () => void;
  // The view a gesture ended at, as the URL keeps it.
  readonly onView: (view: SceneView) => void;
  // The 3D view cannot go on.
  readonly onFail: (cause: unknown) => void;
  // A part of the region did not load; the rest stays.
  readonly onIncomplete: () => void;
}

export class NoWebGl extends Error {
  override readonly name = "NoWebGl";
}

// More pixels than this cost frames without looking sharper.
const MOST_PIXELS = 2.7e6;
const MOST_RATIO = 1.6;
const SMALL_SCREEN = "(width < 64rem), (pointer: coarse)";

function sameCamera(frame: Frame, last: Frame | undefined): boolean {
  return (
    last !== undefined &&
    frame.x === last.x &&
    frame.y === last.y &&
    frame.z === last.z &&
    frame.distance === last.distance &&
    frame.width === last.width &&
    frame.height === last.height &&
    frame.right[0] === last.right[0] &&
    frame.right[1] === last.right[1] &&
    frame.forward[2] === last.forward[2]
  );
}

export async function startScene(options: SceneOptions): Promise<SceneController> {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: canPresentHdr(),
    antialias: true,
    powerPreference: "high-performance",
  });
  if (gl === null) throw new NoWebGl();
  try {
    const compiled = compileScene(gl);
    const assets = await Effect.runPromise(
      openScene(
        options.url,
        options.map.getView().getCenter(),
        options.signal,
        distanceAt(options.map.getView().getResolution() ?? 0, options.map.getSize()?.[1] ?? 0),
      ),
      { signal: options.signal },
    );
    const landscape = await prepareLandscape(gl, assets, options.signal);
    await compiled.wait(options.signal);
    options.signal.throwIfAborted();
    return new SceneController(options, assets, canvas, gl, compiled, landscape);
  } catch (cause) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw cause;
  }
}

export class SceneController {
  readonly #options: SceneOptions;
  readonly #assets: SceneAssets;
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #host = document.createElement("div");
  readonly #pinCanvas = document.createElement("canvas");
  readonly #pins: PinOverlay;
  #creatureRequest: AbortController | undefined;
  readonly #loader: ChunkLoader;
  readonly #chunks = new Map<SceneChunk, LoadedPart>();
  readonly #gestures: SceneGestures;
  readonly #paused: Array<Interaction> = [];
  readonly #stops: Array<() => void> = [];
  readonly #small = matchMedia(SMALL_SCREEN).matches;
  #renderer: SceneRenderer | undefined;
  #live: SceneView;
  #ease: { readonly from: SceneView; readonly to: SceneView; readonly start: number } | undefined;
  #height: number | undefined;
  #drawn: Frame | undefined;
  #shown = false;
  #streamFrame: ReturnType<typeof setTimeout> | undefined;
  readonly #queue: WebGLSync[] = [];
  // The chosen floor, which a selection keeps wherever the camera goes.
  #floor: Dungeon | undefined;
  // The same floor while the camera shows it: only then is the land cut open.
  #open: Dungeon | undefined;
  #floorZ = 0;
  #reveal = 0;
  #passage:
    | {
        readonly to: Dungeon | undefined;
        readonly start: number;
        readonly from: number;
        readonly fromZ: number;
        readonly swap: boolean;
        z: number;
      }
    | undefined;
  #fitPending: string | undefined;
  #entrance: string | undefined;
  #navigation = 0;
  #rooms: Promise<Pack | undefined> | undefined;
  #request: AbortController | undefined;
  readonly #motion = matchMedia("(prefers-reduced-motion: reduce)");
  #visible = true;
  #waterFrame = 0;
  #waterSeconds = 0;
  #lastWater = 0;

  constructor(
    options: SceneOptions,
    assets: SceneAssets,
    canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    compiled: ReturnType<typeof compileScene>,
    landscape: Awaited<ReturnType<typeof prepareLandscape>>,
  ) {
    const { map } = options;
    this.#options = options;
    this.#live = clampView(options.view);
    this.#assets = assets;
    this.#canvas = canvas;
    this.#gl = gl;
    this.#renderer = new SceneRenderer(gl, assets, this.#small, compiled, landscape);
    this.#pins = new PinOverlay(
      map,
      this.#pinCanvas,
      (x, y) => (this.#open ? this.#floorZ : assets.terrain.surface(x, y)),
      assets.terrain.surface,
    );
    this.#gestures = new SceneGestures({
      shift: (from, to) => this.#shift(from, to),
      orbit: (turn, tilt) => {
        this.#ease = undefined;
        this.#live = clampView({ turn: this.#live.turn + turn, tilt: this.#live.tilt + tilt });
        map.render();
      },
      step: (turn, tilt) => {
        this.#navigated();
        const from = this.#ease?.to ?? this.#live;
        const view = roundView({ turn: from.turn + turn, tilt: from.tilt + tilt });
        this.#turnTo(view);
        options.onView(view);
      },
      begin: () => {
        this.#navigated();
        this.#moveCards();
      },
      end: () => {
        options.onView(roundView(this.#live));
        map.render();
      },
    });
    this.#loader = new ChunkLoader(assets, options.url, {
      uploadSheets: (signal) => this.#renderer?.prepareSheets(signal),
      added: (loaded) => {
        this.#chunks.set(loaded.chunk, loaded);
        this.#renderer?.add(loaded);
        // Batch distant arrivals without throttling gestures, the opening draw or close views.
        if (this.#shown && this.#drawn && this.#drawn.distance > 620) {
          this.#streamFrame ??= setTimeout(() => this.#changed(), 100);
        } else this.#changed();
        this.#show();
      },
      removed: (chunk) => {
        this.#chunks.delete(chunk);
        this.#renderer?.remove(chunk);
        this.#changed();
      },
      failed: (cause) => {
        if (this.#shown) options.onIncomplete();
        else options.onFail(cause);
      },
    });
    const lost = (event: Event): void => {
      event.preventDefault();
      this.#creatureRequest?.abort();
      this.#creatureRequest = undefined;
      this.#pins.locateCreature = undefined;
      this.#queue.length = 0;
      this.#stopWater();
      this.#renderer?.dispose();
      this.#renderer = undefined;
    };
    const restored = (): void => {
      try {
        const renderer = new SceneRenderer(gl, assets, this.#small);
        for (const loaded of this.#chunks.values()) renderer.add(loaded);
        renderer.setDungeon(this.#open?.mesh);
        this.#renderer = renderer;
        this.#changed();
      } catch (cause) {
        options.onFail(cause);
      }
    };
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);
    this.#stops.push(() => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
    });
    const frame = this.#frame();
    this.#loader.update(frame, true);
    if (assets.manifest.chunks.length === 0) this.#show();
  }

  setDungeon(plan: Plan | undefined, level: number, baseUrl: string, entrance?: string): void {
    this.#request?.abort();
    if (this.#fitPending !== plan?.id) this.#fitPending = undefined;
    const changed = this.#entrance !== entrance;
    this.#entrance = entrance;
    if (this.#floor?.plan === plan && (!plan || this.#floor?.level === level)) {
      if (changed && entrance && this.#floor) this.#focus(this.#floor, false);
      return;
    }
    const navigation = this.#navigation;
    const apply = (floor: Dungeon | undefined) => {
      if (floor && this.#navigation === navigation)
        this.#focus(floor, this.#floor?.plan === floor.plan || this.#fitPending === floor.plan.id);
      this.#fitPending = undefined;
      this.#floor = floor;
      this.#changed();
    };
    if (!plan) return apply(undefined);
    const request = new AbortController();
    this.#request = request;
    const file = this.#assets.terrain.underground;
    if (file && !this.#rooms) {
      const url = new URL(file, new URL(this.#options.url, location.href));
      this.#rooms = loadUnderground(url.href, this.#options.signal).catch(() => {
        this.#rooms = undefined;
        if (!this.#options.signal.aborted) this.#options.onIncomplete();
        return undefined;
      });
    }
    void dungeon(plan, level, baseUrl, request.signal, this.#rooms, this.#assets.terrain.surface)
      .then((floor) => {
        if (!request.signal.aborted) apply(floor);
      })
      .catch((cause: unknown) => {
        if (!request.signal.aborted) this.#options.onFail(cause);
      });
  }

  // A slow underground pack must never pull the camera back after the next gesture.
  readonly #navigated = () => {
    this.#navigation++;
    this.#fitPending = undefined;
  };

  #focus(floor: Dungeon, fit: boolean): void {
    const { map } = this.#options;
    if (map.getView().getInteracting() || this.#gestures.active) return;
    const view = fitFloor(
      map,
      floor,
      this.#ease?.to ?? this.#live,
      this.#assets.terrain.surface,
      this.#entrance,
      fit,
    );
    if (view) {
      this.#turnTo(view);
      this.#options.onView(view);
    }
  }

  #elevation(floor: Dungeon): number {
    const [w, s, e, n] = floor.mesh.bounds;
    return (
      floor.mesh.elevation ??
      (w <= e ? this.#assets.terrain.surface((w + e) / 2, (s + n) / 2) - 1.6 : 0)
    );
  }

  #setOpen(floor: Dungeon | undefined): void {
    if (this.#open === floor) return;
    this.#open = floor;
    if (floor) this.#floorZ = this.#elevation(floor);
    this.#renderer?.setDungeon(floor?.mesh);
    this.#pins.setDungeon(floor);
    this.#pins.groundChanged();
  }

  #advanceFloor(to: Dungeon | undefined, z: number): void {
    const now = performance.now();
    if (to !== (this.#passage ? this.#passage.to : this.#open)) {
      this.#passage = {
        to,
        start: now,
        from: this.#reveal,
        fromZ: z,
        z,
        swap: !!this.#open && !!to && this.#open !== to,
      };
    }
    const move = this.#passage;
    if (!move) return;
    const t = this.#motion.matches ? 1 : Math.min(1, (now - move.start) / MOVE_DURATION_MS);
    if (t === 1) {
      this.#setOpen(to);
      this.#passage = undefined;
      this.#reveal = to ? 1 : 0;
      this.#drawn = undefined;
      return;
    }
    const target = to ? this.#elevation(to) : (this.#height ?? z);
    move.z = move.fromZ + (target - move.fromZ) * inAndOut(t);
    // Hold the departing mesh through the fade, swapping storeys only at zero opacity.
    if (to && (!move.swap || t >= 0.5)) this.#setOpen(to);
    this.#reveal = move.swap
      ? t < 0.5
        ? move.from * (1 - inAndOut(t * 2))
        : inAndOut(t * 2 - 1)
      : move.from + ((to ? 1 : 0) - move.from) * inAndOut(t);
  }

  #changed(): void {
    clearTimeout(this.#streamFrame);
    this.#streamFrame = undefined;
    if (this.#open) this.#floorZ = this.#elevation(this.#open);
    this.#stopWater();
    this.#drawn = undefined;
    this.#pins.groundChanged();
    this.#options.map.render();
  }

  // Cards and names point at pixels, which an orbit moves without moving the 2D view.
  #moveCards(): void {
    this.#options.map.dispatchEvent(new MapEvent("movestart", this.#options.map));
  }

  #show(): void {
    if (this.#shown) return;
    const { map } = this.#options;
    this.#moveCards();
    const viewport = map.getViewport();
    if (viewport === undefined) throw new Error("a map without a viewport");
    this.#host.className = "atlas-map-scene";
    this.#host.append(this.#canvas, this.#pinCanvas);
    viewport.insertBefore(this.#host, viewport.querySelector(".ol-overlaycontainer"));
    for (const interaction of map.getInteractions().getArray())
      if (
        interaction.getActive() &&
        [DragPan, DragZoom, KeyboardPan, PinchZoom].some((kind) => interaction instanceof kind)
      ) {
        interaction.setActive(false);
        this.#paused.push(interaction);
      }
    map.addInteraction(this.#gestures);
    map.scene = {
      fitInterior: (id) => {
        if (this.#floor?.plan.id === id) this.#focus(this.#floor, true);
        else this.#fitPending = id;
      },
      pixelOf: this.#pins.pixelOf,
      pinAt: this.#pins.pinAt,
      nameAt: this.#pins.nameAt,
      startAt: this.#pins.startAt,
      coordinateAt: ([x = 0, y = 0]) => this.#coordinateAt(x, y),
    };
    const draw = map.on("postrender", () => this.#draw());
    // The right button orbits instead.
    const menu = (event: Event): void => event.preventDefault();
    viewport.addEventListener("wheel", this.#navigated, { passive: true });
    viewport.addEventListener("contextmenu", menu);
    this.#stops.push(() => {
      unByKey(draw);
      viewport.removeEventListener("wheel", this.#navigated);
      viewport.removeEventListener("contextmenu", menu);
    });
    if (canPresentHdr()) {
      this.#stops.push(
        watchHdr(this.#canvas, this.#gl, (present) => {
          this.#renderer?.setHdr(present);
          this.#changed();
        }),
      );
    }
    if (this.#renderer?.hasWater) {
      const resume = () => {
        this.#stopWater();
        if (this.#visible && !document.hidden && !this.#motion.matches) {
          this.#drawn = undefined;
          map.render();
        }
      };
      const observer = new IntersectionObserver(([entry]) => {
        if (entry && entry.isIntersecting !== this.#visible) {
          this.#visible = entry.isIntersecting;
          resume();
        }
      });
      observer.observe(this.#host);
      this.#motion.addEventListener("change", resume);
      document.addEventListener("visibilitychange", resume);
      this.#stops.push(() => {
        observer.disconnect();
        this.#motion.removeEventListener("change", resume);
        document.removeEventListener("visibilitychange", resume);
        this.#stopWater();
      });
    }
    map.renderSync();
    this.#shown = true;
    this.#options.onShown();
    const next = requestAnimationFrame(() => this.#loader.update(this.#frame()));
    this.#stops.push(() => cancelAnimationFrame(next));
  }

  // From the URL, a button or Back. What a gesture just wrote is where the camera already is.
  setView(view: SceneView): void {
    if (!this.#shown || this.#gestures.active) return;
    if (sameView(roundView(this.#ease?.to ?? this.#live), roundView(view))) return;
    this.#moveCards();
    this.#turnTo(view);
  }

  #turnTo(view: SceneView): void {
    const to = clampView(view);
    if (this.#motion.matches) {
      this.#ease = undefined;
      this.#live = to;
    } else this.#ease = { from: this.#live, to, start: performance.now() };
    this.#options.map.render();
  }

  #advance(): void {
    const ease = this.#ease;
    if (ease === undefined) return;
    const part = Math.min(1, (performance.now() - ease.start) / MOVE_DURATION_MS);
    if (part === 1) {
      this.#live = ease.to;
      this.#ease = undefined;
      return;
    }
    const t = easeOut(part);
    // The short way round.
    const turn = ((ease.to.turn - ease.from.turn + 540) % 360) - 180;
    this.#live = {
      turn: turned(ease.from.turn + turn * t),
      tilt: ease.from.tilt + (ease.to.tilt - ease.from.tilt) * t,
    };
  }

  #frame(): Frame {
    const { map } = this.#options;
    const view = map.getView();
    const [x = 0, y = 0] = view.getCenter() ?? [];
    const [width = 1, height = 1] = map.getSize() ?? [];
    return frameOf(
      { x, y, resolution: view.getResolution() ?? 1 },
      this.#live,
      [Math.max(1, width), Math.max(1, height)],
      this.#assets.terrain.surface,
      this.#passage?.z ?? (this.#open ? this.#floorZ : this.#height),
    );
  }

  #coordinateAt(x: number, y: number): Coordinate {
    const frame = this.#frame();
    const at = unproject(frame, x, y, this.#open ? this.#floorZ : frame.z);
    // Near the horizon a pixel is kilometres wide, so a zoom there would leap away.
    return at === undefined || Math.hypot(at[0] - frame.x, at[1] - frame.y) > 5 * frame.distance
      ? [frame.x, frame.y]
      : [...at];
  }

  #shift(
    [fromX, fromY]: readonly [number, number],
    [toX, toY]: readonly [number, number],
  ): readonly [number, number] {
    if (!this.#gestures.active) this.#navigated();
    const frame = this.#frame();
    const plane = this.#open ? this.#floorZ : frame.z;
    const from = unproject(frame, fromX, fromY, plane);
    const to = unproject(frame, toX, toY, plane);
    const near = (at: readonly [number, number] | undefined) =>
      at !== undefined && Math.hypot(at[0] - frame.x, at[1] - frame.y) < 4 * frame.distance;
    if (from !== undefined && to !== undefined && near(from) && near(to))
      return [from[0] - to[0], from[1] - to[1]];
    // Past there the ground moves as it does at the middle of the screen.
    const metres = this.#options.map.getView().getResolution() ?? 1;
    const across = (fromX - toX) * metres;
    const along = ((toY - fromY) * metres) / Math.max(0.3, -frame.forward[2]);
    const [rightX, rightY] = frame.right;
    return [across * rightX - along * rightY, across * rightY + along * rightX];
  }

  #resize(width: number, height: number): void {
    const ratio = window.devicePixelRatio;
    const scene = Math.min(ratio, MOST_RATIO, Math.sqrt(MOST_PIXELS / (width * height)));
    for (const [canvas, scale] of [
      [this.#canvas, scene],
      [this.#pinCanvas, ratio],
    ] as const) {
      const across = Math.max(1, Math.round(width * scale));
      const down = Math.max(1, Math.round(height * scale));
      if (canvas.width === across && canvas.height === down) continue;
      canvas.width = across;
      canvas.height = down;
      this.#drawn = undefined;
    }
  }

  #draw(): void {
    const { map } = this.#options;
    const [width = 0, height = 0] = map.getSize() ?? [];
    if (width < 1 || height < 1) return;
    this.#advance();
    this.#resize(width, height);
    const settling = this.#settleHeight();
    let frame = this.#frame();
    const floor = this.#floor;
    const visible = floor && floorInView(frame, floor.mesh.bounds, frame.z) ? floor : undefined;
    if (this.#passage || visible !== this.#open) {
      this.#advanceFloor(visible, frame.z);
      frame = this.#frame();
    }
    const view = map.getView();
    const moving =
      settling ||
      this.#passage !== undefined ||
      this.#ease !== undefined ||
      this.#gestures.active ||
      view.getAnimating() ||
      view.getInteracting();
    const renderer = this.#renderer;
    if (!renderer) return;
    const moved = this.#passage || !sameCamera(frame, this.#drawn);
    if (moved || renderer.creatures) {
      const gl = this.#gl;
      // Keep one frame in flight behind the newest view. Always submit the final frame.
      if (this.#queue.length >= 2) {
        const head = this.#queue[0]!;
        if (moving && this.#drawn && gl.clientWaitSync(head, 0, 0) === gl.TIMEOUT_EXPIRED) {
          map.render();
          return;
        }
        gl.deleteSync(head);
        this.#queue.shift();
      }
    }
    this.#pins.draw(frame, this.#live.turn, moving);
    if (this.#pins.creatures.length && !this.#creatureRequest) {
      this.#creatureRequest = new AbortController();
      const { signal } = this.#creatureRequest;
      const invalidate = () => {
        this.#drawn = undefined;
        map.render();
      };
      void import("./creatures.ts")
        .then(({ createCreatures }) =>
          createCreatures(this.#gl, this.#options.url, signal, invalidate, () =>
            this.#chunks.values(),
          ),
        )
        .then((layer) => {
          if (signal.aborted) return;
          renderer.creatures = layer;
          this.#pins.locateCreature = layer.locate;
          invalidate();
        })
        .catch(() => {
          // Older scene builds contain pins without optional creature packs.
        });
    }
    const changed = renderer.updateCreatures(this.#pins.creatures);
    if (changed || moved) {
      const gl = this.#gl;
      if (this.#shown) this.#loader.update(frame);
      this.#drawn = frame;
      if (this.#open) {
        this.#stopWater();
        renderer.drawDungeon(
          frame,
          this.#floorZ,
          this.#open.mesh.elevation !== undefined,
          this.#waterSeconds,
          this.#reveal,
        );
      } else this.#drawLandscape(frame, renderer);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) this.#queue.push(sync);
    }

    // OpenLayers schedules a render when the view changes, including when interaction ends.
    if (this.#ease || this.#passage || settling) map.render();
  }

  #stopWater(): void {
    cancelAnimationFrame(this.#waterFrame);
    this.#waterFrame = 0;
    this.#lastWater = 0;
  }

  #waterClock(now: number): number {
    if (this.#lastWater) this.#waterSeconds += Math.min(0.15, (now - this.#lastWater) / 1000);
    this.#lastWater = now;
    return this.#waterSeconds;
  }

  #drawLandscape(frame: Frame, renderer: SceneRenderer): void {
    cancelAnimationFrame(this.#waterFrame);
    const animate =
      renderer.hasWater &&
      frame.distance < 620 &&
      this.#visible &&
      !document.hidden &&
      !this.#motion.matches;
    const start = performance.now();
    if (!animate) this.#stopWater();
    renderer.draw(frame, animate ? this.#waterClock(start) : this.#waterSeconds);
    if (!animate) return;
    let cached = false;
    const tick = (now: number) => {
      // Leave the cache alone during camera gestures. The regular frames already move the waves.
      if (!cached && now - start >= 180) {
        if (!renderer.visibleWater) {
          this.#stopWater();
          return;
        }
        renderer.draw(frame, this.#waterClock(now), true);
        cached = true;
      } else if (cached && now - this.#lastWater >= 1000 / (this.#small ? 15 : 24)) {
        renderer.ripple(this.#waterClock(now));
      }
      this.#waterFrame = requestAnimationFrame(tick);
    };
    this.#waterFrame = requestAnimationFrame(tick);
  }

  // The camera follows the ground under the centre smoothly, so a bank or a roof edge is no jolt.
  #settleHeight(): boolean {
    const view = this.#options.map.getView();
    const [x = 0, y = 0] = view.getCenter() ?? [];
    const target = this.#assets.terrain.surface(x, y);
    const height = this.#height;
    if (height === undefined || this.#motion.matches || Math.abs(target - height) < 0.05) {
      this.#height = target;
      return false;
    }
    this.#height = height + (target - height) * 0.18;
    return true;
  }

  dispose(): void {
    clearTimeout(this.#streamFrame);
    this.#creatureRequest?.abort();
    this.#request?.abort();
    this.#loader.dispose();
    for (const sync of this.#queue) this.#gl.deleteSync(sync);
    this.#queue.length = 0;
    for (const stop of this.#stops) stop();
    this.#renderer?.dispose();
    this.#renderer = undefined;
    if (!this.#shown) {
      this.#gl.getExtension("WEBGL_lose_context")?.loseContext();
      return;
    }
    const { map } = this.#options;
    this.#moveCards();
    map.scene = undefined;
    map.removeInteraction(this.#gestures);
    if (this.#gestures.active) map.getView().endInteraction(0);
    for (const interaction of this.#paused) interaction.setActive(true);
    this.#host.remove();
    map.render();
  }
}
