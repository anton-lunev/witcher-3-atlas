import { Schema } from "effect";
import { memoize } from "effect/Function";
import { FloorId, type ContainersFile, type Feature, type InteriorIndex } from "../data/schema.ts";
import { pointInPolygon } from "./model.ts";

// The salt mine's gameplay trigger spans both caves. These chests sit 9 cm and 15 cm
// below their pictured triggers, on the salt_mine and tm4_abandoned_brickmakers_village layers.
const trigger = "F39A40A6-4E077F3F-8FF4128D-C4E17796";
const floor = (id: string) =>
  Schema.decodeSync(FloorId)(id + ".61A9E9EF-452F6EE7-5855D2A4-7F117EF2");
const broad = floor(trigger);
const chests = new Map([
  [
    "velen-novigrad/W3AnimatedContainer/67D09069-4EC700B5-B0FA77A4-F5F87484",
    floor("AB3894C4-4F876688-A2FFFC8B-722E7575"),
  ],
  [
    "velen-novigrad/W3AnimatedContainer/9C8B7F81-4EB7ADE4-7C8909A0-532A9E81",
    floor("EA0E0FC8-4AE3D400-10FA9AAE-803F6FC1"),
  ],
]);

export const mineChestFloor = (id: string, current: FloorId) =>
  current === broad ? (chests.get(id) ?? current) : current;

export const sceneContainers = memoize((file: ContainersFile): ContainersFile => {
  if (file.region !== "velen-novigrad") return file;
  const source = file.floors.findIndex((ref) => ref.floor === broad);
  if (source < 0) return file;
  const containers = file.containers.map((container) => {
    if (container.floor !== source) return container;
    const target = chests.get(container.id);
    if (!target) return container;
    const floor = file.floors.findIndex((ref) => ref.floor === target);
    return floor < 0 ? container : { ...container, floor };
  });
  return { ...file, containers };
});

const teleports = new Map([
  ["velen-novigrad/Teleport/q104_teleport4_pair", "novigrad_salt_mine_03"],
  ["velen-novigrad/Teleport/q104_teleport_from_queen", "novigrad_salt_mine_09"],
]);

export function mineLinks(index: InteriorIndex, features: ReadonlyArray<Feature>) {
  if (index.region !== "velen-novigrad") return { index, features };
  const volume = index.interiors.find((room) => room.id === trigger);
  if (!volume) return { index, features };
  const floors = index.interiors.flatMap((room) => room.floors);
  const pins = features.map((pin) => {
    if (pin.floorId !== broad) return pin;
    const name = teleports.get(pin.id);
    if (!name) return pin;
    const target = floors.find((piece) => piece.name === name && piece.image);
    return target && pointInPolygon(target.footprint, pin.position)
      ? { ...pin, floorId: target.id }
      : pin;
  });
  // Entrance 25 already belongs to the brickmakers' cave. Entrance 14 sits at the
  // edge of the mine's seventh map tile, above the underground trigger.
  const door = volume.entrances.find(
    (entry) => entry.featureId === "velen-novigrad/Entrance/cave_entrance_14",
  );
  const target = floors.find((piece) => piece.name === "novigrad_salt_mine_07" && piece.image);
  if (!door || !target || !pointInPolygon(target.footprint, door.position))
    return { index, features: pins };
  const link = {
    ...door,
    floorId: target.id,
    link: "nearest" as const,
    distance: Math.max(0, door.position.z - target.maxZ, target.minZ - door.position.z),
  };
  const villageDoor = "velen-novigrad/Entrance/cave_entrance_25";
  const hasVillageDoor = index.interiors.some(
    (room) => room !== volume && room.entrances.some((entry) => entry.featureId === villageDoor),
  );
  const interiors = index.interiors.map((room) => {
    if (room === volume)
      return {
        ...room,
        entrances: room.entrances.filter(
          (entry) => entry !== door && !(hasVillageDoor && entry.featureId === villageDoor),
        ),
      };
    if (!room.floors.includes(target)) return room;
    return { ...room, entrances: [...room.entrances, link] };
  });
  return { index: { ...index, interiors }, features: pins };
}
