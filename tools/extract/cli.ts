import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Console, Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import { type AtlasEntry, CoverageReport } from "../../src/data/schema.ts";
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
/** The typed errors `runExtract` rejects with, which the command reports in one line. */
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

/** A failed system call, such as `EACCES`, `EPERM`, `EBUSY` or `ENOSPC`. */
export type SystemError = Error & { readonly code: string; readonly syscall: string };

/**
 * True for an `Error` with a string `code` and a string `syscall`, the form
 * Node gives a failed system call. Node's own argument and range errors have a
 * `code` and no `syscall`; they are defects and keep their stack.
 */
export function isSystemError(error: unknown): error is SystemError {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    "syscall" in error &&
    typeof error.syscall === "string"
  );
}

/**
 * The line to print to standard error after a run whose coverage report is
 * `report`, stored at `file`: a warning naming each family whose count differs
 * from the measured one; otherwise a note when the build has no measured
 * counts at all; nothing when every measured count agrees.
 */
export function coverageNotice(report: CoverageReport, file: string): string | undefined {
  const measured = report.sources.flatMap(({ family, region, found, expected }) =>
    expected === undefined ? [] : [{ family, region, found, expected }],
  );
  const differing = measured.filter(({ found, expected }) => found !== expected);
  if (differing.length > 0) {
    const counts = differing
      .map(
        ({ family, region, found, expected }) =>
          `${family}${region === undefined ? "" : ` in ${region}`} found ${found}, expected ${expected}`,
      )
      .join("; ");
    return `warning: build ${report.gameBuild} differs from its measured counts: ${counts}; see ${file}`;
  }
  if (measured.length === 0) {
    return `note: build ${report.gameBuild} has no measured counts, so its coverage was not compared; see ${file}`;
  }
  return undefined;
}

const decodeCoverage = Schema.decodeUnknownSync(CoverageReport);

/** Prints the success line, then the coverage notice of the report the run wrote, if there is one. */
const announce = Effect.fnUntraced(function* (out: string, entry: AtlasEntry) {
  yield* Console.log(
    `atlas.json written to ${out} (build ${entry.gameBuild}, regions: ${entry.regions.length})`,
  );
  const file = join(out, entry.coverage);
  const notice = yield* Effect.sync(() => {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return coverageNotice(decodeCoverage(parsed), file);
  });
  if (notice !== undefined) {
    yield* Console.error(notice);
  }
});

const report = (error: ExtractFailure | SystemError) =>
  Effect.andThen(
    Console.error(
      `extract failed: ${isExtractFailure(error) ? describeFailure(error) : error.message}`,
    ),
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
        "Comma-separated IDs of the regions that get tiles, interiors and quests (defaults to every region in the game)",
      ),
      Flag.optional,
      Flag.map(Option.map(names)),
    ),
    roomFit: Flag.Boolean("room-fit").pipe(
      Flag.withDescription(
        "Also run the Toussaint room fit, which places no picture in build 5.0.0.1145604 and takes about a minute",
      ),
      Flag.withDefault(false),
    ),
  },
  Effect.fn(function* ({ gameRoot, out, detailRegions, roomFit }) {
    const selected = Option.getOrUndefined(detailRegions);
    yield* Effect.tryPromise({
      try: () =>
        runExtract({
          gameRoot,
          out,
          roomFit,
          // exactOptionalPropertyTypes requires omitting detailRegions when no flag is passed.
          ...(selected === undefined ? {} : { detailRegions: selected }),
        }),
      // A failed system call is reported in one line; any other untyped error is a defect with its stack.
      catch: (cause) => {
        if (isExtractFailure(cause) || isSystemError(cause)) return cause;
        throw cause;
      },
    }).pipe(
      Effect.andThen((entry) => announce(out, entry)),
      Effect.catch(report),
    );
  }),
).pipe(Command.withDescription("Read an installed game and write the atlas data"));

if (import.meta.main) {
  // sharp encodes on libuv's thread pool, which is 4 threads unless this is set before its first use.
  process.env.UV_THREADPOOL_SIZE ??= String(availableParallelism());
  extract.pipe(
    Command.run({ version: "0.0.0" }),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
