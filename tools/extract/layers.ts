import { type Cr2wChunk, parseResource } from "./cr2w.ts";
import type { Game, GameResource } from "./game.ts";
import { chunkFields } from "./stored-fields.ts";
import { transformOf } from "./transform.ts";

/** Where an entity or a component is placed, with the parts a file does not store filled in. */
export interface Transform {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  /** Degrees; 0 when not stored. */
  readonly rotation: { readonly roll: number; readonly pitch: number; readonly yaw: number };
  /** 1 when not stored. */
  readonly scale: { readonly x: number; readonly y: number; readonly z: number };
}

/** An entity placed in a world layer: a chunk whose parent chunk is the layer's `CLayer`. */
export interface LayerEntity {
  /** The depot path of the `.w2l`. */
  readonly layer: string;
  readonly bundle: string;
  readonly chunk: number;
  readonly className: string;
  /** "" when not stored. */
  readonly guid: string;
  readonly tags: ReadonlyArray<string>;
  readonly transform: Transform;
  /** The depot path of the `.w2ent` the entity is created from. */
  readonly template: string | undefined;
  readonly properties: Readonly<Record<string, unknown>>;
  /** The chunks whose parent is this entity. */
  readonly components: ReadonlyArray<Cr2wChunk>;
}

export type LayerVisitor = (entities: ReadonlyArray<LayerEntity>, layer: GameResource) => void;

/**
 * The `.w2l` layers of the worlds stored in `worldDirs`: those whose depot
 * path, with a `/` put in front, contains `/levels/<dir>/`, so that a layer of
 * an expansion (`dlc/ep1/levels/novigrad/…`) counts too. In path order.
 */
export function worldLayers(
  game: Game,
  worldDirs: ReadonlyArray<string>,
): ReadonlyArray<GameResource> {
  const segments = worldDirs.map((dir) => `/levels/${dir}/`);
  return game
    .list(".w2l")
    .filter((layer) => segments.some((segment) => `/${layer.entry.path}`.includes(segment)));
}

/**
 * The entities of `layer` in chunk order: each chunk whose parent chunk is a
 * `CLayer`, with the chunks whose parent it is as its components. A layer
 * that does not parse throws what `parseResource` throws, naming the layer.
 */
export function readLayer(game: Game, layer: GameResource): ReadonlyArray<LayerEntity> {
  const path = layer.entry.path;
  const resource = parseResource(game.read(path), path);
  const { chunks } = resource;
  const children = new Map<number, Array<Cr2wChunk>>();
  for (const chunk of chunks) {
    const siblings = children.get(chunk.parent);
    if (siblings === undefined) {
      children.set(chunk.parent, [chunk]);
    } else {
      siblings.push(chunk);
    }
  }
  return chunks
    .filter((chunk) => chunks[chunk.parent]?.className === "CLayer")
    .map((chunk): LayerEntity => {
      const fields = chunkFields(resource, chunk);
      return {
        layer: path,
        bundle: layer.bundle,
        chunk: chunk.index,
        className: chunk.className,
        guid: fields.string("guid") ?? "",
        tags: fields.strings("tags") ?? [],
        transform: transformOf(chunk.properties["transform"], path),
        template: fields.importPathOrNone("template"),
        properties: chunk.properties,
        components: children.get(chunk.index) ?? [],
      };
    });
}

/**
 * Reads each layer of `worldLayers(game, worldDirs)` once, in path order, and
 * calls every visitor with its entities and the layer. Returns the number of
 * layers read.
 */
export function scanLayers(
  game: Game,
  worldDirs: ReadonlyArray<string>,
  visitors: ReadonlyArray<LayerVisitor>,
): number {
  const layers = worldLayers(game, worldDirs);
  for (const layer of layers) {
    const entities = readLayer(game, layer);
    for (const visit of visitors) {
      visit(entities, layer);
    }
  }
  return layers.length;
}
