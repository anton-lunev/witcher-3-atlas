import { Schema } from "effect";
import { UiElementsFile } from "../../src/data/schema.ts";

export const frameFile = (ratio: number) => `data/ui/frameSelectMap-${ratio}.0123456789abcdef.svg`;
export const FILE = Schema.decodeSync(UiElementsFile)({
  sources: [],
  frames: [
    {
      name: "frameSelectMap",
      files: [frameFile(1), frameFile(2), frameFile(3)],
      width: 10,
      height: 10,
      slice: 9,
      fill: false,
    },
  ],
  symbols: [
    {
      name: "pinGlow",
      files: [
        "data/ui/pinGlow.0000000000000001.svg",
        "data/ui/pinGlow.0000000000000002.svg",
        "data/ui/pinGlow.0000000000000003.svg",
      ],
      width: 10,
      height: 10,
    },
    {
      name: "changeArrow",
      files: [
        "data/ui/changeArrow.0000000000000001.webp",
        "data/ui/changeArrow.0000000000000002.webp",
        "data/ui/changeArrow.0000000000000003.webp",
      ],
      width: 29,
      height: 26,
    },
  ],
  bitmaps: [
    { name: "vignette", file: "data/ui/vignette.fedcba9876543210.webp", width: 512, height: 256 },
  ],
});
