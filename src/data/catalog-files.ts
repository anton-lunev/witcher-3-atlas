import type { ContainersFile, FloorContainers } from "./schema.ts";

export function floorContainerRows(file: ContainersFile): FloorContainers {
  return file.containers.flatMap(({ id, kind, position, pins, floor, template }) => {
    const ref = floor === undefined ? undefined : file.floors[floor];
    const nameStringId = file.templates[template]?.nameStringId;
    return ref === undefined
      ? []
      : [
          {
            id,
            kind,
            position,
            ...(pins === undefined ? {} : { pins }),
            floorId: ref.floor,
            ...(nameStringId === undefined ? {} : { nameStringId }),
          },
        ];
  });
}
