export { groundCover } from "./island-of-mist/ground.mjs";
export { atmosphere } from "./island-of-mist/mist.mjs";
export { canopyFilter, plants } from "./island-of-mist/plants.mjs";
export { readPlant } from "../plants.mjs";

// These textures have holes that the game materials do not flag, so the converter draws them solid.
const unflaggedCutouts = /^(hornwort|bear_fur_flat(_old)?)$/;

export function exclude(path, items) {
  return unflaggedCutouts.test(items[0].name);
}

// The cave set also forms open cliffs here, including the rock under the lighthouse.
export function include({ name }) {
  return name !== "cave_entrance_distance_block" && name.startsWith("cave_");
}

export const water = { level: 0 };
