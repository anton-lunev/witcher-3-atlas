import type { PlanePoint } from "../../src/interiors/model.ts";
import { type Cr2wChunk, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { DEFAULT_AREA_HEIGHT } from "./interiors.ts";
import { chunkFields } from "./stored-fields.ts";
import { type Transform, applyTransform, rotationMatrix, transformOf } from "./transform.ts";

const AREA_CLASS = "CR4InteriorAreaComponent";
const TEMPLATE_SUFFIX = ".w2ent";
const MESH_CLASS = /MeshComponent$/;
const AREA_MARKER = Buffer.from(AREA_CLASS);

/** One mesh of a template's furniture, in the template's frame. */
export interface FurnitureMesh {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One interior area of a template: where it stands in the template, and the height it spans. */
export interface TemplateArea {
  readonly guid: string;
  readonly transform: Transform;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * The furniture of each area as offsets in the area's own frame, `x` along its heading and `y` to
 * its left: the template's meshes whose height lies within the area's. Keyed by the area's GUID.
 */
export function furnitureByArea(
  areas: ReadonlyArray<TemplateArea>,
  meshes: ReadonlyArray<FurnitureMesh>,
): ReadonlyMap<string, ReadonlyArray<PlanePoint>> {
  const result = new Map<string, ReadonlyArray<PlanePoint>>();
  for (const area of areas) {
    const [r0, r1, r2] = rotationMatrix(area.transform.rotation);
    const { position } = area.transform;
    const points = meshes.flatMap((mesh) => {
      if (mesh.z < area.minZ || mesh.z >= area.maxZ) return [];
      const dx = mesh.x - position.x;
      const dy = mesh.y - position.y;
      const dz = mesh.z - position.z;
      // The transpose undoes the area's rotation.
      return [
        {
          x: r0[0] * dx + r1[0] * dy + r2[0] * dz,
          y: r0[1] * dx + r1[1] * dy + r2[1] * dz,
        },
      ];
    });
    result.set(area.guid, points);
  }
  return result;
}

function templateArea(file: string, chunk: Cr2wChunk): TemplateArea | undefined {
  const fields = chunkFields({ file }, chunk);
  const guid = fields.string("guid");
  const local = fields.vectors("localPoints");
  if (guid === undefined || local.length < 3) return undefined;
  const transform = transformOf(chunk.properties["transform"], file);
  const heights = local.map((point) => applyTransform(transform, point).z);
  const height = fields.finite("height") ?? DEFAULT_AREA_HEIGHT;
  return {
    guid,
    transform,
    minZ: Math.min(...heights),
    maxZ: Math.max(...heights) + height * transform.scale.z,
  };
}

function meshesOf(file: string, chunks: ReadonlyArray<Cr2wChunk>): ReadonlyArray<FurnitureMesh> {
  const buffer = chunks
    .map((chunk) => chunk.properties["streamingDataBuffer"])
    .find((value) => value instanceof Uint8Array && value.length > 0);
  if (!(buffer instanceof Uint8Array)) return [];
  return parseResource(buffer, `${file} streamingDataBuffer`).chunks.flatMap((chunk) =>
    MESH_CLASS.test(chunk.className) && chunk.properties["transform"] !== undefined
      ? [transformOf(chunk.properties["transform"], file).position]
      : [],
  );
}

/**
 * The furniture of every interior area defined in an entity template, by the area's GUID: a
 * layer entity built from a template keeps the GUID of the template's area, but its own
 * streaming buffer holds no furniture. Of templates that define one GUID with different furniture,
 * the first by depot path wins, and the GUID is listed in `collisions`.
 */
export function readAreaFurniture(game: Game): {
  readonly byGuid: ReadonlyMap<string, ReadonlyArray<PlanePoint>>;
  readonly collisions: ReadonlyArray<string>;
} {
  const byGuid = new Map<string, ReadonlyArray<PlanePoint>>();
  const collisions = new Set<string>();
  const files = game.list(TEMPLATE_SUFFIX).map((resource) => resource.entry.path);
  for (const file of files.toSorted((p, q) => (p < q ? -1 : p > q ? 1 : 0))) {
    const bytes = game.read(file);
    // A text scan first: parsing all templates would take minutes.
    if (!Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(AREA_MARKER)) {
      continue;
    }
    const { chunks } = parseResource(bytes, file);
    const areas = chunks.flatMap((chunk) =>
      chunk.className === AREA_CLASS ? (templateArea(file, chunk) ?? []) : [],
    );
    if (areas.length === 0) continue;
    for (const [guid, points] of furnitureByArea(areas, meshesOf(file, chunks))) {
      const known = byGuid.get(guid);
      if (known === undefined) byGuid.set(guid, points);
      else if (JSON.stringify(known) !== JSON.stringify(points)) collisions.add(guid);
    }
  }
  return { byGuid, collisions: [...collisions] };
}
