import { expect, test } from "vitest";
import { artFile } from "../../src/ui/gameUi.tsx";
import { FILE } from "./game-ui-fixture.ts";

test("a picture's file is the one for the device pixel ratio, rounded down and kept within 1 to 3", () => {
  const files = FILE.symbols[0]!.files;
  expect([0.5, 1, 1.25, 1.5, 2, 2.75, 3, 4].map((ratio) => artFile(files, ratio))).toEqual([
    files[0],
    files[0],
    files[0],
    files[0],
    files[1],
    files[1],
    files[2],
    files[2],
  ]);
});
