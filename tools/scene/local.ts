import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Schema } from "effect";
import { createServer } from "vite";
import { readJson } from "../read-json.ts";
import { readHeaders } from "../headers.ts";
import { shareSceneFiles, stageScenes } from "./stage.ts";

/** The full game extract, else White Orchard's, which has tiles and quests only there. */
const ATLASES = ["reference/atlas3d/source", "reference/white-orchard/source"];

/**
 * Serves the app over real atlas data and the local 3D packs, leaving `public/` and its fixtures
 * as they are: `pnpm dev` still shows fixture-land.
 */
const { values } = parseArgs({
  options: {
    atlas: { type: "string" },
    scenes: { type: "string", default: ".atlas-scenes" },
    out: { type: "string", default: ".local-atlas" },
    port: { type: "string", default: "5199" },
    "no-serve": { type: "boolean", default: false },
  },
});
const chosen = values.atlas ?? ATLASES.find((dir) => existsSync(join(dir, "atlas.json")));
if (chosen === undefined) throw new Error(`no atlas.json in ${ATLASES.join(" or ")}; pass --atlas`);
const atlas = resolve(chosen);
const scenes = resolve(values.scenes);
const out = resolve(values.out);

const decodeEntry = Schema.decodeUnknownSync(
  Schema.StructWithRest(
    Schema.Struct({
      regions: Schema.Array(
        Schema.StructWithRest(Schema.Struct({ id: Schema.String }), [
          Schema.Record(Schema.String, Schema.Unknown),
        ]),
      ),
    }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  ),
);
const entry = decodeEntry(readJson(join(atlas, "atlas.json")));

const sceneOf = (region: string): string | undefined => {
  const dir = join(scenes, region);
  if (!existsSync(dir)) return undefined;
  const manifest = readdirSync(dir).find((name) => /^scene\.[0-9a-f]{16}\.json$/u.test(name));
  return manifest === undefined ? undefined : `scenes/${region}/${manifest}`;
};
const regions = entry.regions.map((region) => {
  const scene = sceneOf(region.id);
  return scene === undefined ? region : { ...region, scene };
});

mkdirSync(out, { recursive: true });
mkdirSync(scenes, { recursive: true });
// Windows makes junctions without administrator rights.
const link = join(out, "data");
const target = join(atlas, "data");
const known = lstatSync(link, { throwIfNoEntry: false });
if (known && !known.isSymbolicLink())
  throw new Error(`${link} is a real directory, not a link; move it away first`);
if (!known || relative(resolve(out, readlinkSync(link)), target) !== "") {
  if (known) unlinkSync(link);
  symlinkSync(target, link, "junction");
}
stageScenes(scenes, out);
writeFileSync(join(out, "atlas.json"), JSON.stringify({ ...entry, regions }));
shareSceneFiles(out);
console.log(`Atlas data: ${atlas}`);
const listed = regions.flatMap(({ id, ...region }) => ("scene" in region ? [id] : []));
console.log(`3D packs: ${listed.join(", ") || "none; run pnpm run scene:pack <region> first"}`);

if (!values["no-serve"]) {
  const server = await createServer({
    publicDir: out,
    plugins: [
      {
        name: "atlas-scene-cache",
        configureServer(server) {
          const headersFor = readHeaders("public");
          server.middlewares.use((request, response, next) => {
            const path = request.url?.split("?")[0] ?? "";
            if (path.startsWith("/scenes/") && existsSync(join(out, path))) {
              for (const [name, value] of headersFor(path)) response.setHeader(name, value);
            }
            next();
          });
        },
      },
    ],
    server: {
      port: Number(values.port),
      strictPort: true,
      // A conversion running beside the app would reload the page over and over.
      watch: { ignored: ["**/reference/**", "**/.atlas-scenes/**", "**/.local-atlas/**"] },
    },
  });
  await server.listen();
  server.printUrls();
}
