// The command line is built with `effect/cli`, which Effect marks unstable as a whole.
// @effect-diagnostics unstableApiUsage:off
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";
import {
  CorruptInput,
  MissingResource,
  UnknownRegion,
  UnsafeOutput,
  UnsupportedVersion,
} from "./errors.ts";
import { runExtract } from "./run.ts";

/** The errors `runExtract` rejects with that the command reports in one line; anything else is a defect. */
export type ExtractFailure =
  | UnsupportedVersion
  | CorruptInput
  | MissingResource
  | UnsafeOutput
  | UnknownRegion;

const isExtractFailure = (cause: unknown): cause is ExtractFailure =>
  cause instanceof UnsupportedVersion ||
  cause instanceof CorruptInput ||
  cause instanceof MissingResource ||
  cause instanceof UnsafeOutput ||
  cause instanceof UnknownRegion;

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
      return undefined;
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
    // A rejection arrives as an `UnknownError` that keeps the rejected value as its `cause`.
    const entry = yield* Effect.tryPromise(() => runExtract({ gameRoot, out, detailRegions })).pipe(
      Effect.catch(({ cause }) => (isExtractFailure(cause) ? report(cause) : Effect.die(cause))),
    );
    if (entry !== undefined) {
      yield* Console.log(
        `atlas.json written to ${out} (build ${entry.gameBuild}, regions: ${entry.regions.length})`,
      );
    }
  }),
).pipe(Command.withDescription("Read an installed game and write the atlas data"));

if (import.meta.main) {
  extract.pipe(
    Command.run({ version: "0.0.0" }),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
