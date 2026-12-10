import { Schema } from "effect";
import { Container, FloorId, StringId, type ContainersFile } from "./schema.ts";

export const LootNames = Schema.Record(Schema.String, StringId);
export type LootNames = typeof LootNames.Type;

export const FloorContainers = Schema.Array(
  Schema.Struct({
    id: Container.fields.id,
    kind: Container.fields.kind,
    position: Container.fields.position,
    pins: Container.fields.pins,
    floorId: FloorId,
  }),
);
export type FloorContainers = typeof FloorContainers.Type;

export const relatedFile = (path: string, suffix: string): string =>
  path.replace(/\.json$/u, `.${suffix}.json`);

export function floorContainerRows(file: ContainersFile): FloorContainers {
  return file.containers.flatMap(({ id, kind, position, pins, floor }) => {
    const ref = floor === undefined ? undefined : file.floors[floor];
    return ref === undefined
      ? []
      : [{ id, kind, position, ...(pins === undefined ? {} : { pins }), floorId: ref.floor }];
  });
}
