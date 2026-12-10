import type { FixturePart } from "./build.ts";
import { pinRecord } from "./pins.ts";
import { pinFile, pinsMounter } from "./regions.ts";

const WORLD = "levels/fixture_land/fixture_land.w2w";
const PIN_FILE = "dlc/fixturelabels/data/game/hub_pins/fixture_land.w2em";
const places = Array.from({ length: 120 }, (_, i) => {
  const id = `fixture_square_${i + 1}`;
  const x = -176 + (i % 12) * 32;
  const y = 16 + Math.floor(i / 12) * 24;
  const type = i % 6 === 0 ? "RoadSign" : i % 3 === 0 ? "RescuingTown" : "NoticeBoard";
  return {
    pin: pinRecord(id, type, [id], [x, y, 2]),
    string: { id: 9000900 + i, key: `map_location_${id}`, text: `Fixture Square ${i + 1}` },
  };
});

export const denseLabelsPart: FixturePart = {
  resources: [
    {
      bundle: "startup.bundle",
      path: "dlc/fixturelabels/fixturelabels.reddlc",
      compression: 0,
      bytes: pinsMounter(WORLD, PIN_FILE),
    },
    {
      bundle: "startup.bundle",
      path: PIN_FILE,
      compression: 1,
      bytes: pinFile(places.map(({ pin }) => pin)),
    },
  ],
  textures: [],
  strings: places.map(({ string }) => string),
};
