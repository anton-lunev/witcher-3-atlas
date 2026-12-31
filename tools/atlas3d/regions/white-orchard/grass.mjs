import { readResource } from "../../../extract/cr2w.ts";
import { occurs } from "../../habitats.mjs";

import { areas } from "./marsh.mjs";
// The grass mask runs south to north. The colour and road images start at the north.
export function groundCover({ game, region, materials, light, elevations, rgb, roads }) {
  const { low } = areas(game, region);
  const world = readResource(game, region.path);
  const cells = world.chunks.find((c) => c.className === "CGrassOccurrenceMap").properties
    .cellMasks;
  const species = Object.fromEntries(cells.map((c) => [c.srtFileName.replace(".srt", ""), c]));
  const mask = readResource(game, region.path.replace(/\.w2w$/, ".grassmask")).chunks[0];
  const bits = mask.tail;
  if (mask.properties.maskRes !== 1024 || bits.length !== 1024 ** 2 / 8)
    throw Error("Unexpected White Orchard grass mask");
  const out = new Uint8Array(1024 ** 2);
  for (let j = 0; j < 1024; j++)
    for (let i = 0; i < 1024; i++) {
      const at = j * 1024 + i;
      out[at] = light[(j >> 1) * 512 + (i >> 1)];
      const bit = (1023 - j) * 1024 + i;
      if (!(bits[bit >> 3] & (1 << (bit & 7)))) continue;
      const p = (2047 - j * 2) * 2049 + 2 * i + 1;
      if (
        elevations[p] < 0.12 ||
        Math.hypot(
          elevations[p + 1] - elevations[p - 1],
          elevations[p + 2049] - elevations[p - 2049],
        ) > 1.35
      )
        continue;
      const word = materials[at],
        id = word & 31;
      if (id === 0 || id === 3 || id === 4 || id >= 14) continue;
      const x = region.x + ((i + 0.5) * region.size) / 1024,
        y = region.y + ((1023.5 - j) * region.size) / 1024;
      let type = 0;
      if (elevations[p] < 0.82 && low(x, y)) type = 8;
      else if (word === 0x222c || word === 0x258b) type = 4;
      else if (occurs(species.dry_high, x, y) && (id === 2 || id === 6 || id === 11)) type = 5;
      else if (
        occurs(species.green_med, x, y) ||
        occurs(species.green_low, x, y) ||
        occurs(species.grass4, x, y)
      ) {
        if (id === 5 || id === 6) type = 6;
        else if (id !== 1 && id !== 10 && id !== 11) type = 1;
        else if (occurs(species.blue_geranium, x, y) || occurs(species.clover, x, y)) type = 7;
        else if (occurs(species.weed_red_high, x, y) || occurs(species.crownbeard, x, y)) type = 3;
        else type = 2;
      } else if (occurs(species.common_low_cluster, x, y)) type = 1;
      out[at] |= type << 4;
    }
  // Carry the sward into the distant colour mipmaps while retaining the lighting and furrows.
  for (let j = 1; j < 4095; j++)
    for (let i = 1; i < 4095; i++) {
      const type = out[(j >> 2) * 1024 + (i >> 2)] >> 4;
      if (!type || type === 8 || roads[(j >> 1) * 2048 + (i >> 1)]) continue;
      const p = 3 * (j * 4096 + i);
      const patch =
        Math.sin(i * 0.15 + j * 0.09 + Math.sin(j * 0.26)) +
        Math.sin(j * 0.23 - i * 0.05) +
        0.6 * Math.sin(i * 0.51 - j * 0.37);
      const green =
        type === 4
          ? Math.min(0.75, Math.max(0, 0.4 + 0.23 * patch))
          : type === 5
            ? 0.08
            : type === 1 || type === 6
              ? 0.12
              : 0.29;
      const v = rgb[p + 1] * (1 + 0.06 * patch);
      rgb[p] = Math.round(rgb[p] * (1 - green) + v * 0.9 * green);
      rgb[p + 1] = Math.round(Math.min(255, rgb[p + 1] * (1 - green) + v * 1.16 * green));
      rgb[p + 2] = Math.round(rgb[p + 2] * (1 - green) + v * 0.48 * green);
    }
  return out;
}
