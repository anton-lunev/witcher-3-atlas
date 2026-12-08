// The command line is built with `effect/cli`, which Effect marks unstable as a whole.
// @effect-diagnostics unstableApiUsage:off
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import {
  CorruptInput,
  ForeignOutput,
  GameNotFound,
  MissingResource,
  UnknownRegion,
  UnsafeOutput,
  UnsupportedVersion,
} from "./errors.ts";
import { gamePaths } from "./game.ts";
import { runExtract } from "./run.ts";

const ExtractFailure = Schema.Union([
  UnsupportedVersion,
  CorruptInput,
  MissingResource,
  UnsafeOutput,
  GameNotFound,
  ForeignOutput,
  UnknownRegion,
]);
/** The errors `runExtract` rejects with that the command reports in one line; anything else is a defect. */
export type ExtractFailure = typeof ExtractFailure.Type;

const isExtractFailure = Schema.is(ExtractFailure);

/** One line that says what failed and which file, path or name to look at. */
export function describeFailure(error: ExtractFailure): string {
  switch (error._tag) {
    case "UnsupportedVersion":
      return `${error.file} has layout ${error.found}; this extractor reads ${error.supported}`;
    case "CorruptInput":
      return `${error.file} is damaged at offset ${error.offset}: ${error.reason}`;
    case "MissingResource":
      return `${error.depotPath} is not in the game data`;
    case "UnsafeOutput":
      return `refusing to write to ${error.out}: it overlaps the game root ${error.gameRoot}`;
    case "GameNotFound":
      return `no game found at ${error.gameRoot}: there is no folder ${gamePaths(error.gameRoot).bundles}`;
    case "ForeignOutput":
      return `${error.out} holds an atlas.json or a data folder that this extractor did not write, so nothing was deleted; choose another --out, or remove atlas.json and data there by hand`;
    case "UnknownRegion":
      return `no region named ${error.region}; the game has: ${error.known.join(", ")}`;
  }
}

/** The names of a comma-separated list, trimmed, without empty ones. */
const names = (list: string): ReadonlyArray<string> =>
  list
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");

const report = (error: ExtractFailure) =>
  Effect.andThen(
    Console.error(`extract failed: ${describeFailure(error)}`),
    Effect.sync(() => {
      process.exitCode = 1;
    }),
  );

/** The `extract` command: reads the game at `--game-root` and writes the atlas into `--out`. */
export const extract = Command.make(
  "extract",
  {
    gameRoot: Flag.String("game-root").pipe(Flag.withDescription("Folder of the installed game")),
    out: Flag.String("out").pipe(
      Flag.withDescription("Folder to write atlas.json and data/ into"),
      Flag.withDefault("public"),
    ),
    detailRegions: Flag.String("detail-regions").pipe(
      Flag.withDescription(
        "Comma-separated IDs of the regions that get tiles, interiors and quests",
      ),
      Flag.withDefault("velen-novigrad"),
      Flag.map(names),
    ),
  },
  Effect.fn(function* ({ gameRoot, out, detailRegions }) {
    yield* Effect.tryPromise({
      try: () => runExtract({ gameRoot, out, detailRegions }),
      catch: (cause) => {
        if (isExtractFailure(cause)) return cause;
        throw cause;
      },
    }).pipe(
      Effect.andThen((entry) =>
        Console.log(
          `atlas.json written to ${out} (build ${entry.gameBuild}, regions: ${entry.regions.length})`,
        ),
      ),
      Effect.catch(report),
    );
  }),
).pipe(Command.withDescription("Read an installed game and write the atlas data"));

if (import.meta.main) {
  extract.pipe(
    Command.run({ version: "0.0.0" }),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
