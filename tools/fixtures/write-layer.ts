import {
  type FixtureChunk,
  type FixtureImport,
  type FixtureProperty,
  type FixtureTransform,
  optionalProp,
  prop,
  templateImport,
  vector,
  writeResource,
} from "./write-resource.ts";

/** x, y, z. */
export type Triple = readonly [number, number, number];

/** A `CR4InteriorAreaComponent`. */
export interface FixtureArea {
  readonly name: string;
  readonly guid: string;
  readonly transform?: FixtureTransform;
  readonly localPoints: ReadonlyArray<Triple>;
  readonly worldPoints: ReadonlyArray<Triple>;
  readonly boundingBox: { readonly min: Triple; readonly max: Triple };
  readonly texture?: string;
  readonly height?: number;
}

/** An entity placed in a layer, with its interior areas. */
export interface FixtureEntity {
  readonly className: string;
  readonly guid?: string;
  /** The tags, or the stored bytes of the `TagList` as they are. */
  readonly tags?: ReadonlyArray<string> | { readonly raw: Uint8Array };
  readonly transform?: FixtureTransform;
  /**
   * The depot path of a `.w2ent`, stored as a handle to an import; or the
   * handle stored as null, or as a handle to chunk `chunk` of the same layer.
   */
  readonly template?: string | null | { readonly chunk: number };
  readonly texture?: string;
  readonly areas?: ReadonlyArray<FixtureArea>;
  /** The world outline of a `CTriggerAreaComponent`, written after the areas. */
  readonly triggerArea?: ReadonlyArray<Triple>;
  /** More stored properties, written after the others. */
  readonly properties?: ReadonlyArray<FixtureProperty>;
}

const AREA_CLASS = "CR4InteriorAreaComponent";
const TEMPLATE_CLASS = "CEntityTemplate";

export const at = (x: number, y: number, z: number) => ({ position: { x, y, z } });

const point = ([x, y, z]: Triple) => vector(x, y, z);
const points = (name: string, list: ReadonlyArray<Triple>): FixtureProperty =>
  prop(name, "array:2,0,Vector", list.map(point));
const transformProp = (transform: FixtureTransform | undefined): ReadonlyArray<FixtureProperty> =>
  optionalProp("transform", "EngineTransform", transform && { transform });

/** Each stored property of `area`, typed as the game stores it. */
function areaProperties(area: FixtureArea): ReadonlyArray<FixtureProperty> {
  return [
    prop("name", "String", area.name),
    prop("guid", "CGUID", area.guid),
    ...transformProp(area.transform),
    points("localPoints", area.localPoints),
    points("worldPoints", area.worldPoints),
    prop("boundingBox", "Box", {
      struct: [
        prop("Min", "Vector", point(area.boundingBox.min)),
        prop("Max", "Vector", point(area.boundingBox.max)),
      ],
    }),
    ...optionalProp("texture", "String", area.texture),
    ...optionalProp("height", "Float", area.height),
  ];
}

/** The areas as chunks whose parent is chunk `parent`. */
const areaChunks = (
  areas: ReadonlyArray<FixtureArea> | undefined,
  parent: number,
): ReadonlyArray<FixtureChunk> =>
  (areas ?? []).map((area) => ({
    className: AREA_CLASS,
    parent,
    properties: areaProperties(area),
  }));

/**
 * A layer: chunk 0 is the `CLayer`, then each entity as a child of chunk 0,
 * each followed at once by its areas as its children. A template path is a
 * handle to an import, one import per distinct path in order of first use.
 */
export function writeLayer(entities: ReadonlyArray<FixtureEntity>): Uint8Array {
  const imports: Array<FixtureImport> = [];
  const importOf = (path: string): number => {
    const found = imports.findIndex((entry) => entry.path === path);
    if (found !== -1) {
      return found;
    }
    imports.push(templateImport(path));
    return imports.length - 1;
  };
  const chunks: Array<FixtureChunk> = [{ className: "CLayer", properties: [] }];
  for (const entity of entities) {
    const index = chunks.length;
    const { template } = entity;
    chunks.push({
      className: entity.className,
      parent: 0,
      properties: [
        ...transformProp(entity.transform),
        ...optionalProp("guid", "CGUID", entity.guid),
        ...optionalProp("tags", "TagList", entity.tags),
        ...optionalProp(
          "template",
          "handle:CEntityTemplate",
          typeof template === "string" ? { import: importOf(template) } : template,
        ),
        ...optionalProp("texture", "String", entity.texture),
        ...(entity.properties ?? []),
      ],
    });
    chunks.push(...areaChunks(entity.areas, index));
    if (entity.triggerArea !== undefined) {
      chunks.push({
        className: "CTriggerAreaComponent",
        parent: index,
        properties: [points("worldPoints", entity.triggerArea)],
      });
    }
  }
  return writeResource({ chunks, imports });
}

/** An entity template: chunk 0 is the `CEntityTemplate`, chunk 1 its `CEntity`, then the areas as children of chunk 1. */
export function writeTemplate(areas: ReadonlyArray<FixtureArea>): Uint8Array {
  return writeResource({
    chunks: [
      { className: TEMPLATE_CLASS, properties: [] },
      { className: "CEntity", parent: 0, properties: [] },
      ...areaChunks(areas, 1),
    ],
  });
}
