import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { afterEach, expect, test, vi } from "vitest";
import type { RegionId } from "../../src/data/schema.ts";
import { extract } from "../../tools/extract/cli.ts";
import { GameNotFound } from "../../tools/extract/errors.ts";
import { readAreaFurniture } from "../../tools/extract/furniture.ts";
import type { Game } from "../../tools/extract/game.ts";
import type { MapSettings } from "../../tools/extract/map-settings.ts";
import { picturePass } from "../../tools/extract/picture-pass.ts";
import type { RegionSource } from "../../tools/extract/regions.ts";
import { type ExtractOptions, runExtract } from "../../tools/extract/run.ts";
import type { TextureCache } from "../../tools/extract/textures.ts";

vi.mock(import("../../tools/extract/run.ts"), async (original) => ({
  ...(await original()),
  // Fails as a missing game does, so the command stops after recording its options.
  runExtract: vi.fn((options: ExtractOptions) =>
    Promise.reject(new GameNotFound({ gameRoot: options.gameRoot })),
  ),
}));
vi.mock(import("../../tools/extract/furniture.ts"), async (original) => ({
  ...(await original()),
  readAreaFurniture: vi.fn(() => ({ byGuid: new Map(), collisions: [] })),
}));
vi.mock(import("../../tools/extract/map-settings.ts"), async (original) => ({
  ...(await original()),
  readMapSettings: (): MapSettings => ({
    worldSize: 8000,
    tileCount: 32,
    minimapTextureSize: 256,
    interiorTextureSize: 2048,
    mapTextureSize: 2048,
    minLod: 0,
    maxLod: 0,
    visible: { minX: 0, maxX: 2048, minY: 0, maxY: 2048 },
  }),
}));

afterEach(() => {
  vi.clearAllMocks();
  process.exitCode = undefined;
});

const command = (args: ReadonlyArray<string>) =>
  Effect.runPromise(
    Command.runWith(extract, { version: "0.0.0" })(args).pipe(Effect.provide(NodeServices.layer)),
  );

test("the room fit is off unless --room-fit is passed, and the flag reaches the extract", async () => {
  await command(["--game-root", "nowhere"]);
  await command(["--game-root", "nowhere", "--room-fit"]);
  expect(vi.mocked(runExtract).mock.calls.map(([options]) => options.roomFit)).toEqual([
    false,
    true,
  ]);
});

test("--help lists --room-fit", async () => {
  const lines: Array<string> = [];
  const log = vi.spyOn(console, "log").mockImplementation((...args) => {
    lines.push(args.join(" "));
  });
  await command(["--help"]);
  log.mockRestore();
  expect(lines.join("\n")).toContain("--room-fit");
});

test("the picture pass reads the furniture and runs the room fit only when asked", () => {
  const toussaint = {
    id: "toussaint" as RegionId,
    gameWorld: "bob",
    worldDirs: [],
    worlds: [],
    areaNames: [],
    nameKeys: [],
    pinFiles: [],
    questPinFiles: [],
  } satisfies RegionSource;
  const textures = { entries: [] } as unknown as TextureCache;
  const pass = (roomFit: boolean) =>
    picturePass({} as Game, textures, [toussaint], ["toussaint"], new Map(), roomFit);
  pass(false);
  expect(readAreaFurniture).not.toHaveBeenCalled();
  pass(true);
  expect(readAreaFurniture).toHaveBeenCalledTimes(1);
});
