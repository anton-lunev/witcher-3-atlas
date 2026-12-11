import { expect, test, vi } from "vitest";
import { picturePass } from "../../tools/extract/picture-pass.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { emptyDir, fixtureGame } from "./helpers.ts";

vi.mock(import("../../tools/extract/picture-pass.ts"), async (original) => {
  const actual = await original();
  return { ...actual, picturePass: vi.fn(actual.picturePass) };
});

test(
  "runExtract hands the room-fit option to the picture pass, off by default",
  { timeout: 60_000 },
  async () => {
    const gameRoot = fixtureGame();
    await runExtract({ gameRoot, out: emptyDir(), detailRegions: ["fixture-land"] });
    await runExtract({ gameRoot, out: emptyDir(), detailRegions: ["fixture-land"], roomFit: true });
    expect(vi.mocked(picturePass).mock.calls.map((call) => call[5])).toEqual([false, true]);
  },
);
