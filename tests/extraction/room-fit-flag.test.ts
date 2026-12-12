import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { afterEach, expect, test, vi } from "vitest";
import { extract } from "../../tools/extract/cli.ts";
import { areaFile, areaRecord, emptyResource, WORLD_CLASS } from "../../tools/fixtures/regions.ts";
import { tilesPart } from "../../tools/fixtures/tiles.ts";
import { u32 } from "../../tools/fixtures/encode.ts";
import { prop, vector, writeResource } from "../../tools/fixtures/write-resource.ts";
import { emptyDir, fixtureGame, loadAtlas } from "./helpers.ts";

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

const command = (args: ReadonlyArray<string>) =>
  Effect.runPromise(
    Command.runWith(extract, { version: "0.0.0" })(args).pipe(Effect.provide(NodeServices.layer)),
  );

const furnishedRoom = (x: number) => {
  const meshes = writeResource({
    chunks: [
      {
        className: "CMeshComponent",
        properties: [
          prop("transform", "EngineTransform", { transform: { position: { x, y: 0, z: 1 } } }),
        ],
      },
    ],
  });
  return writeResource({
    chunks: [
      {
        className: "CEntityTemplate",
        properties: [
          prop("streamingDataBuffer", "DataBuffer", {
            raw: Uint8Array.from([...u32(meshes.length), ...meshes]),
          }),
        ],
      },
      {
        className: "CR4InteriorAreaComponent",
        parent: 0,
        properties: [
          prop("guid", "CGUID", "A0000000-00000000-00000000-00000001"),
          prop("localPoints", "array:2,0,Vector", [
            vector(0, 0, 0),
            vector(4, 0, 0),
            vector(0, 4, 0),
          ]),
        ],
      },
    ],
  });
};

test(
  "only --room-fit reports conflicting furniture for a Toussaint room",
  { timeout: 60_000 },
  async () => {
    const world = "levels/bob/bob.w2w";
    const resource = (path: string, bytes: Uint8Array) => ({
      bundle: "startup.bundle",
      path,
      bytes,
      compression: 0 as const,
    });
    const gameRoot = fixtureGame(undefined, [
      tilesPart,
      {
        resources: [
          resource("game/world.w2am", areaFile([areaRecord(1, "AN_FixtureLand", world)])),
          resource(world, emptyResource(WORLD_CLASS)),
          resource("rooms/a.w2ent", furnishedRoom(1)),
          resource("rooms/b.w2ent", furnishedRoom(2)),
        ],
        textures: [],
        strings: [],
      },
    ]);
    const collisions = async (flags: ReadonlyArray<string>) => {
      const out = emptyDir();
      await command(["--game-root", gameRoot, "--out", out, ...flags]);
      return loadAtlas(out).coverage.unresolved.filter(
        ({ kind }) => kind === "interior-furniture-guid",
      );
    };
    expect(await collisions([])).toEqual([]);
    expect(await collisions(["--room-fit"])).toEqual([
      {
        kind: "interior-furniture-guid",
        reference: "templates",
        reason: expect.stringContaining("1 area GUIDs"),
      },
    ]);
  },
);

test("--help lists --room-fit", async () => {
  const lines: Array<string> = [];
  vi.spyOn(console, "log").mockImplementation((...args) => {
    lines.push(args.join(" "));
  });
  await command(["--help"]);
  expect(lines.join("\n")).toContain("--room-fit");
});
