import type { ContainersFile, FloorContainers } from "./schema.ts";

export function floorContainerRows(file: ContainersFile): FloorContainers {
  return file.containers.flatMap(({ id, kind, position, pins, floor }) => {
    const ref = floor === undefined ? undefined : file.floors[floor];
    return ref === undefined
      ? []
      : [{ id, kind, position, ...(pins === undefined ? {} : { pins }), floorId: ref.floor }];
  });
}
