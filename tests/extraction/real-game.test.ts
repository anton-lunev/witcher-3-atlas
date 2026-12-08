import { describe, expect, test } from "vitest";
import { openGame } from "../../tools/extract/game.ts";

const root = process.env["ATLAS_GAME_ROOT"];

// Values read from build 5.0.0.1145604 and recorded in docs/data-sources.md.
describe.skipIf(root === undefined)("the installed game, build 5.0.0.1145604", () => {
  test("bundles", () => {
    const game = openGame(root!);
    expect(game.build).toBe("5.0.0.1145604");
    expect(game.bundles).toHaveLength(31);
    expect(game.list(".w2em")).toHaveLength(9);
    expect(game.list(".w2am").map((resource) => resource.entry.path)).toEqual(["game/world.w2am"]);
    expect(game.find("game/hub_pins/novigrad.w2em")?.bundle).toBe("startup.bundle");
    const world = game.read("game/world.w2am");
    expect(world.length).toBe(3187);
    expect(new TextDecoder().decode(world.subarray(0, 4))).toBe("CR2W");
    game.close();
  });
});
