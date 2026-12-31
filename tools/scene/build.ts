import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { readAtlas3d, readPrototype } from "./intermediate.ts";
import { packScene } from "./pack.ts";

const USAGE = `usage: pnpm run scene:pack <region> [--from prototype|atlas3d] [--source <folder>]
  [--out .atlas-scenes] [--chunk-cells 64] [--range <metres>]
  Without --range every chunk stays loaded, so distant forests and landmarks never disappear.`;

/** A region wider than this is cut into chunks unless the command says otherwise. */
const WHOLE_REGION = 2200;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: "string" },
    source: { type: "string" },
    out: { type: "string", default: ".atlas-scenes" },
    "chunk-cells": { type: "string" },
    range: { type: "string" },
  },
});
const [region] = positionals;
/** White Orchard comes from the prototype only where the generator has not made it yet. */
const generated = existsSync(
  join(resolve(values.source ?? "reference/atlas3d"), "white-orchard", "world.json"),
);
const from = values.from ?? (region === "white-orchard" && !generated ? "prototype" : "atlas3d");
const amount = (text: string | undefined): number | undefined => {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(USAGE);
  return value;
};
if (
  region === undefined ||
  !/^[-a-z0-9]+$/u.test(region) ||
  !["prototype", "atlas3d"].includes(from) ||
  (from === "prototype" && region !== "white-orchard")
)
  throw new Error(USAGE);

const source =
  from === "prototype"
    ? readPrototype(resolve(values.source ?? "reference/white-orchard"))
    : readAtlas3d(resolve(values.source ?? "reference/atlas3d"), region);
const large = source.world.size > WHOLE_REGION;
const { manifest, files } = packScene(source, {
  chunkCells: amount(values["chunk-cells"]) ?? (large ? 64 : undefined),
  splitDetails: true,
  overviewModels: large,
  range: amount(values.range),
  gzip: (bytes) => gzipSync(bytes, { level: 9 }),
});
const target = join(resolve(values.out), region);
const temporary = `${target}.partial`;
rmSync(temporary, { recursive: true, force: true });
mkdirSync(temporary, { recursive: true });
for (const [name, bytes] of files) writeFileSync(join(temporary, name), bytes);
rmSync(target, { recursive: true, force: true });
renameSync(temporary, target);
const total = [...files.values()].reduce((sum, { length }) => sum + length, 0);
console.log(`${join(target, manifest)}: ${files.size} files, ${(total / 1e6).toFixed(1)} MB`);
