import type { Section } from "./container.ts";

/** What the packer needs of one region, whichever converter made it. */
export interface SceneSource {
  readonly region: string;
  readonly world: { readonly minX: number; readonly minY: number; readonly size: number };
  readonly heights: {
    /** Metres, (cells + 1)², rows going north from the southwest corner. */
    readonly grid: Float32Array;
    readonly cells: number;
  };
  /** Finer ground: per refined cell (split + 1)² offsets from its southwest corner's height. */
  readonly patches: {
    readonly split: number;
    readonly step: number;
    readonly cells: Uint32Array;
    readonly heights: Int16Array;
  };
  /** One level in metres, a level per grid point (`DRY` for none), or no water at all. */
  readonly waterSlot?: number;
  readonly water: number | Float32Array | undefined;
  /** Square byte images, rows going south from the northwest corner. */
  readonly roads: Uint8Array;
  readonly cover: Uint8Array;
  readonly atmosphere?: Uint8Array;
  readonly openings?: Int16Array;
  readonly underground?: Readonly<Record<string, Section>>;
  readonly ground: Uint8Array;
  readonly surfaces: Uint8Array;
  readonly sheets: Readonly<Record<"roof" | "facade" | "prop", SheetSource>>;
  readonly roofTint: readonly [number, number, number];
  readonly roofUnderlay?: readonly [number, number];
  readonly models: ReadonlyArray<ModelSource>;
  readonly species: ReadonlyArray<SpeciesSource>;
  readonly trees: ReadonlyArray<TreeSource>;
}
export interface SheetSource {
  readonly size: number;
  readonly images: ReadonlyArray<Uint8Array>;
}
export interface ModelSource {
  readonly tier: number;
  /** Twelve per placement: three basis vectors × 10 000, then the position in centimetres. */
  readonly placements: Int32Array;
  /** Six planes of x, y, z, u, v (each a running difference) and the material id. */
  readonly vertices: Int16Array;
  /** A running difference. */
  readonly indices: Uint16Array;
}
export interface SpeciesSource {
  readonly name: string;
  readonly height: number;
  readonly span: number;
  /** Metres of one unit of `TreeSource.height`. */
  readonly step: number;
  readonly near: ShapeSource;
  readonly mid: ShapeSource;
  readonly leaf: Uint8Array;
}
export interface ShapeSource {
  /** Half floats, nine per vertex. */
  readonly vertices: Uint16Array;
  readonly indices: Uint16Array;
}
export interface TreeSource {
  readonly kind: number;
  readonly x: number;
  readonly y: number;
  readonly height: number;
}
