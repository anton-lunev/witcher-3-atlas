import type { Effect } from "effect";
import type { SceneChunk, SceneManifest } from "../data/scene-schema.ts";
import type { Model, TreeShape } from "./library.ts";
import type { CityLibraries } from "./prepare.ts";
import type { Pack } from "./pack.ts";
import type { PatchMesh, Terrain } from "./terrain.ts";

export interface Species {
  readonly height: number;
  readonly span: number;
  readonly near: TreeShape;
  readonly mid: TreeShape;
  readonly leaf: ImageBitmap;
}

export interface SceneAssets {
  readonly manifest: SceneManifest;
  readonly city?: CityLibraries;
  readonly opening: Map<string, Promise<Pack>>;
  readonly terrain: Terrain;
  readonly roads: Uint8Array;
  readonly cover: Uint8Array;
  readonly atmosphere?: Uint8Array;
  readonly ground: ImageBitmap;
  readonly surfaces: ImageBitmap;
  readonly sheets: Readonly<Record<"roof" | "facade" | "prop", ReadonlyArray<ImageBitmap>>>;
  readonly loadSheets?: Effect.Effect<void, unknown>;
  readonly species: ReadonlyArray<Species>;
}

export interface LoadedChunk {
  readonly chunk: SceneChunk;
  readonly patch: PatchMesh;
  readonly placed: ReadonlyArray<{
    readonly id: number;
    readonly model: Model;
    // Three basis vectors and the position of each placement.
    readonly matrices: Float32Array;
  }>;
  // x, y, z, height and a random 0 to 1 per tree, by species.
  readonly trees: ReadonlyArray<Float32Array>;
}

export type LoadedPart = LoadedChunk | Pick<LoadedChunk, "chunk" | "placed">;
