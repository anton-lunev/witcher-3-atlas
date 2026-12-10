import type { FixturePart } from "./build.ts";
import { pinRecord } from "./pins.ts";
import { pinFile, pinsMounter } from "./regions.ts";

const WORLD = "levels/fixture_land/fixture_land.w2w";
const PIN_FILE = "dlc/fixturelabels/data/game/hub_pins/fixture_land.w2em";
const namedPairs = [
  { tag: "alder_inn_signpost", type: "RoadSign", x: 20, y: -24, name: "Inn at Alder Crossing" },
  {
    tag: "alder_inn_notice",
    type: "NoticeBoard",
    x: 20,
    y: -60,
    name: "The Inn at Alder Crossing!",
  },
  { tag: "alder_market", type: "RescuingTown", x: -115, y: -45, name: "Alder Orchard Market" },
] as const;
const places = Array.from({ length: 120 }, (_, i) => {
  const id = `fixture_square_${i + 1}`;
  const x = -176 + (i % 12) * 32;
  const y = 16 + Math.floor(i / 12) * 24;
  const type = i % 6 === 0 ? "RoadSign" : i % 3 === 0 ? "RescuingTown" : "NoticeBoard";
  return {
    pin: pinRecord(id, type, [id], [x, y, 2]),
    string: { id: 9002000 + i, key: `map_location_${id}`, text: `Fixture Square ${i + 1}` },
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
      bytes: pinFile([
        ...places.map(({ pin }) => pin),
        ...namedPairs.map(({ tag, type, x, y }) => pinRecord(tag, type, [tag], [x, y, 2])),
      ]),
    },
  ],
  textures: [],
  strings: [
    ...places.map(({ string }) => string),
    ...namedPairs.map(({ tag, name }, index) => ({
      id: 9002121 + index,
      key: `map_location_${tag}`,
      text: name,
    })),
    {
      id: 9002120,
      key: "map_description_fixture_square_1",
      text: [
        "This signpost marks the old meeting square at the west end of the road. Follow the low wall north and you will find the orchard gate, with a stone trough just beyond it.",
        "A second road runs down to the water. Travellers waiting for the ferry usually stop beneath the roof by the notice board. From there, the last house on the right is the miller's.",
        "The narrow lane behind the mill leads back to the square. The wheel is easy to hear from the bridge when the river is running high.",
      ].join("<br><br>"),
    },
  ],
};
