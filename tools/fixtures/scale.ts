import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Predicate, Schema } from "effect";
import sharp from "sharp";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import * as Atlas from "../../src/data/schema.ts";
import { contentHash } from "../hash.ts";
import { REAL_SCALE, type RegionScale, type Scale } from "./scale-profile.ts";

// Grows an extracted fixture (atlas.json and data/ under `--data`) to the magnitudes of a real
// extraction: the fixture's own entries are cloned with new IDs, generated names and positions
// spread over a region of the real size; the art is generated noise and flat colour. Nothing comes
// from the game. Every file it writes is decoded with the app's schemas before it is kept.

type Rec = Record<string, unknown>;

const isRec = Predicate.isObject;

function rec(value: unknown, what = "value"): Rec {
  if (!isRec(value)) throw new Error(`expected an object for ${what}`);
  return value;
}

function arr(value: unknown, what = "value"): Array<unknown> {
  if (!Array.isArray(value)) throw new Error(`expected an array for ${what}`);
  return value;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

const field = (value: Rec, key: string, what = key): Array<unknown> => arr(value[key], what);

// A seeded generator, so a run gives the same fixture every time.
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (below: number) => Math.floor(next() * below),
    pick: <T>(list: ReadonlyArray<T>): T => {
      const value = list[Math.floor(next() * list.length)];
      if (value === undefined) throw new Error("nothing to pick from");
      return value;
    },
    hex: (digits: number) =>
      Array.from({ length: digits }, () => Math.floor(next() * 16).toString(16)).join(""),
  };
}
type Random = ReturnType<typeof random>;

const WORDS = [
  "silver",
  "stone",
  "river",
  "north",
  "south",
  "old",
  "high",
  "low",
  "black",
  "white",
  "red",
  "green",
  "iron",
  "oak",
  "pine",
  "mill",
  "tower",
  "bridge",
  "forest",
  "hill",
  "lake",
  "field",
  "gate",
  "harbor",
  "cave",
  "ruin",
  "camp",
  "well",
  "road",
  "cross",
  "hollow",
  "ridge",
  "marsh",
  "meadow",
  "glade",
  "vale",
  "keep",
  "watch",
  "bell",
  "lantern",
  "anchor",
  "barrel",
  "chest",
  "wolf",
  "bear",
  "fox",
  "crow",
  "owl",
  "hound",
  "boar",
  "stag",
  "eagle",
  "serpent",
  "sword",
  "blade",
  "shield",
  "boots",
  "gloves",
  "helm",
  "ring",
  "amulet",
  "scroll",
  "letter",
  "map",
  "key",
  "potion",
  "oil",
  "bomb",
  "herb",
  "root",
  "leaf",
  "flower",
  "seed",
  "bark",
  "resin",
  "salt",
  "copper",
  "gold",
  "linen",
  "leather",
  "silk",
  "glass",
  "candle",
  "rope",
  "nail",
  "hammer",
  "winter",
  "summer",
  "spring",
  "autumn",
  "storm",
  "frost",
  "ember",
  "ash",
  "dawn",
  "dusk",
  "merchant",
  "smith",
  "hunter",
  "farmer",
  "sailor",
  "guard",
  "scribe",
  "monk",
  "baker",
  "miner",
];
const SYLLABLES = [
  "ко",
  "ра",
  "ми",
  "ст",
  "ве",
  "ло",
  "на",
  "де",
  "ри",
  "го",
  "ту",
  "ба",
  "ле",
  "сы",
  "жа",
  "по",
  "чи",
  "ву",
];

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// Generated text of about `length` characters: a name for short lengths, sentences for long ones.
function text(rng: Random, length: number, russian: boolean): string {
  const word = () =>
    russian
      ? Array.from({ length: 2 + rng.int(3) }, () => rng.pick(SYLLABLES)).join("")
      : rng.pick(WORDS);
  const words: Array<string> = [];
  for (let size = 0; size < length;) {
    const next = word();
    words.push(next);
    size += next.length + 1;
  }
  if (length <= 40) return words.map(capital).join(" ");
  return words
    .map((next, index) => (index % 10 === 0 ? capital(next) : index % 10 === 9 ? `${next}.` : next))
    .join(" ");
}

type Table = "main" | "items" | "bestiary";

// The string tables of every locale; new IDs above the fixture's own.
class Strings {
  readonly tables: ReadonlyArray<{
    readonly locale: string;
    readonly table: Table;
    readonly file: Rec;
  }>;
  readonly #rng: Random;
  readonly #lengths: Record<Table, number>;
  readonly #budgets: Record<Table, number>;
  readonly #minted: Record<Table, Array<string>> = { main: [], items: [], bestiary: [] };
  #next = 9_500_000;

  constructor(
    tables: Strings["tables"],
    rng: Random,
    lengths: Record<Table, number>,
    budgets: Record<Table, number>,
  ) {
    this.tables = tables;
    this.#rng = rng;
    this.#lengths = lengths;
    this.#budgets = budgets;
  }

  // A text for a cloned entity: new until the table's budget is spent, then one already made, as
  // the game's entities share their names and descriptions.
  reuse(base: string): string {
    const where = this.#tableOf(base);
    const minted = this.#minted[where];
    if (minted.length >= this.#budgets[where]) return this.#rng.pick(minted);
    const id = this.fresh(base);
    minted.push(id);
    return id;
  }

  #tableOf(id: string): Table {
    for (const { table, file } of this.tables) {
      if (table !== "main" && id in rec(file["strings"])) return table;
    }
    return "main";
  }

  // A new ID in `base`'s table (or `table`), with generated text in every locale.
  fresh(base: string, length?: number, table?: Table): string {
    const id = String(this.#next++);
    const where = table ?? this.#tableOf(base);
    const size = length ?? this.#lengths[where];
    const chars = Math.max(4, Math.round(size * (0.6 + this.#rng.next() * 0.8)));
    for (const entry of this.tables) {
      if (entry.table !== where) continue;
      rec(entry.file["strings"])[id] = text(this.#rng, chars, entry.locale === "ru");
    }
    return id;
  }

  count(table: Table): number {
    const first = this.tables.find((entry) => entry.table === table);
    return first === undefined ? 0 : Object.keys(rec(first.file["strings"])).length;
  }
}

interface CloneRules {
  readonly suffix: string;
  readonly ids: ReadonlySet<string>;
  readonly strings: Strings;
  readonly shift?: { readonly dx: number; readonly dy: number };
  readonly drop?: ReadonlySet<string>;
}

const STRING_ID = /(?:^s|S)tringId$/;
const STRING_IDS = /StringIds$/;

// A deep copy with new IDs, new strings and every point moved by `shift`.
function clone(value: unknown, rules: CloneRules, key = ""): unknown {
  if (typeof value === "string") {
    if (rules.ids.has(key)) return `${value}${rules.suffix}`;
    if (STRING_ID.test(key)) return rules.strings.reuse(value);
    return value;
  }
  if (Array.isArray(value)) {
    if (STRING_IDS.test(key)) return value.map((id) => rules.strings.reuse(str(id)));
    return value.map((item) => clone(item, rules, key));
  }
  if (isRec(value)) {
    const copy: Rec = {};
    for (const [name, item] of Object.entries(value)) {
      if (rules.drop?.has(name) === true) continue;
      copy[name] = clone(item, rules, name);
    }
    if (
      rules.shift !== undefined &&
      typeof copy["x"] === "number" &&
      typeof copy["y"] === "number"
    ) {
      copy["x"] = Math.round((copy["x"] + rules.shift.dx) * 100) / 100;
      copy["y"] = Math.round((copy["y"] + rules.shift.dy) * 100) / 100;
    }
    return copy;
  }
  return value;
}

function firstPoint(value: unknown): { x: number; y: number } | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const point = firstPoint(item);
      if (point !== undefined) return point;
    }
    return undefined;
  }
  if (!isRec(value)) return undefined;
  if (typeof value["x"] === "number" && typeof value["y"] === "number")
    return { x: value["x"], y: value["y"] };
  for (const item of Object.values(value)) {
    const point = firstPoint(item);
    if (point !== undefined) return point;
  }
  return undefined;
}

interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

// A shift that moves `entity`'s first point to a random place in `bounds`.
function scatter(entity: unknown, bounds: Bounds, rng: Random) {
  const from = firstPoint(entity) ?? { x: 0, y: 0 };
  const margin = (bounds.maxX - bounds.minX) * 0.02;
  return {
    dx: bounds.minX + margin + rng.next() * (bounds.maxX - bounds.minX - 2 * margin) - from.x,
    dy: bounds.minY + margin + rng.next() * (bounds.maxY - bounds.minY - 2 * margin) - from.y,
  };
}

// Appends clones of the list's own entries until it holds `target`.
function grow(
  list: Array<unknown>,
  target: number,
  make: (base: unknown, index: number) => unknown,
): void {
  const originals = list.length;
  if (originals === 0) return;
  for (let index = 0; list.length < target; index += 1) {
    list.push(make(list[index % originals], index));
  }
}

const guid = (rng: Random, prefix: string) =>
  `${prefix}${rng.hex(8 - prefix.length)}-${rng.hex(8)}-${rng.hex(8)}-${rng.hex(8)}`.toUpperCase();

// --- Art -----------------------------------------------------------------------------------

interface Art {
  readonly bytes: Buffer;
}

// A WebP of noise over a flat colour, near `target` bytes: noise strength decides the size.
async function noiseWebp(size: number, target: number, seed: number): Promise<Art> {
  const rng = random(seed);
  const base = [rng.int(200), rng.int(200), rng.int(200)];
  const encode = async (strength: number) => {
    const pixels = Buffer.alloc(size * size * 3);
    for (let index = 0; index < pixels.length; index += 1) {
      const channel = base[index % 3] ?? 0;
      pixels[index] = Math.max(
        0,
        Math.min(255, channel + Math.round((rng.next() - 0.5) * strength)),
      );
    }
    return sharp(pixels, { raw: { width: size, height: size, channels: 3 } })
      .webp({ quality: 80 })
      .toBuffer();
  };
  let low = 0;
  let high = 255;
  let best = await encode(64);
  for (let step = 0; step < 7; step += 1) {
    const middle = (low + high) / 2;
    const bytes = await encode(middle);
    if (Math.abs(bytes.length - target) < Math.abs(best.length - target)) best = bytes;
    if (bytes.length < target) low = middle;
    else high = middle;
  }
  return { bytes: best };
}

function fixturePath(out: string, path: string): string {
  if (path.split("/").some((part) => !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part))) {
    throw new Error(`invalid fixture path: ${path}`);
  }
  return join(out, path);
}

function writeData(out: string, path: string, bytes: Uint8Array): void {
  const file = fixturePath(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

// Writes `count` distinct pictures of about `bytes` each under `folder`, named `<stem>_<n>.<hash>.webp`.
async function pictures(
  out: string,
  folder: string,
  stem: string,
  count: number,
  size: number,
  bytes: number,
  seed: number,
): Promise<ReadonlyArray<string>> {
  const bases = await Promise.all(
    Array.from({ length: 4 }, (_, index) => noiseWebp(size, bytes, seed + index)),
  );
  const paths: Array<string> = [];
  for (let index = 0; index < count; index += 1) {
    const base = bases[index % bases.length];
    if (base === undefined) continue;
    const data = Buffer.concat([base.bytes]);
    // A RIFF chunk the decoder skips keeps the picture valid and the bytes distinct.
    const tag = Buffer.alloc(12);
    tag.write("XTRA", 0, "ascii");
    tag.writeUInt32LE(4, 4);
    tag.writeUInt32LE(index, 8);
    const file = Buffer.concat([data, tag]);
    file.writeUInt32LE(file.length - 8, 4);
    const path = `${folder}/${stem}_${index}.${contentHash(file)}.webp`;
    writeData(out, path, file);
    paths.push(path);
  }
  return paths;
}

// --- Regions -------------------------------------------------------------------------------

interface RegionFiles {
  readonly id: string;
  manifest: Rec;
  readonly files: Map<string, unknown>;
}

const REGION_FILES = [
  "features",
  "interiors",
  "quests",
  "merchants",
  "herbs",
  "containers",
  "featuredContainers",
  "containerFloors",
  "monsters",
] as const;

function readRegion(out: string, entry: Rec): RegionFiles {
  const manifestPath = str(entry["manifest"]);
  const manifest = rec(JSON.parse(readFileSync(fixturePath(out, manifestPath), "utf8")));
  const base = dirname(manifestPath);
  const files = new Map<string, unknown>();
  const listed = rec(manifest["files"]);
  for (const name of REGION_FILES) {
    const file = str(listed[name]);
    if (file !== "")
      files.set(name, JSON.parse(readFileSync(fixturePath(out, [base, file].join("/")), "utf8")));
  }
  return { id: str(entry["id"]), manifest, files };
}

// The tile pyramid of a region `side` metres wide: each level's grid holds its tile count, the
// cells past it are absent; every tile is one of a few noise pictures.
async function tiles(
  out: string,
  region: string,
  side: number,
  kind: "regional" | "outdoor",
  counts: ReadonlyArray<number>,
  tileBytes: number,
  seed: number,
): Promise<Rec> {
  const tileSize = kind === "regional" ? 1024 : 512;
  const art = await Promise.all(
    Array.from({ length: 6 }, (_, index) => noiseWebp(tileSize, tileBytes, seed + index)),
  );
  const levels: Array<Rec> = [];
  const resolutions: Array<number> = [];
  const members: Array<{ path: string; bytes: Buffer }> = [];
  let width = 0;
  counts.forEach((count, z) => {
    width = Math.max(width + 1, Math.ceil(Math.sqrt(count)));
    const rows = Math.ceil(count / width);
    resolutions.push(side / (width * tileSize));
    const absent: Array<Rec> = [];
    for (let cell = 0; cell < width * rows; cell += 1) {
      const x = cell % width;
      const y = Math.floor(cell / width);
      if (cell >= count) {
        absent.push({ x, y });
        continue;
      }
      const picture = art[(x + y * 3) % art.length];
      if (picture !== undefined)
        members.push({ path: `${z}/${x}/${y}.webp`, bytes: picture.bytes });
    }
    levels.push({ z, minX: 0, maxX: width - 1, minY: 0, maxY: rows - 1, absent });
  });
  const hash = contentHash(
    new TextEncoder().encode(
      members.map((member) => `${member.path}\t${member.bytes.length}`).join("\n") + kind + region,
    ),
  );
  const folder = `tiles/${kind}-${hash}`;
  for (const member of members)
    writeData(out, `data/regions/${region}/${folder}/${member.path}`, member.bytes);
  return {
    _tag: "Available",
    kind,
    urlTemplate: `${folder}/{z}/{x}/{y}.webp`,
    tileSize,
    origin: { x: -side / 2, y: side / 2 },
    resolutions,
    levels,
  };
}

interface Grown {
  // Clones of each original feature, by original ID.
  readonly featureClones: Map<string, Array<string>>;
  readonly features: ReadonlyArray<Rec>;
  readonly quests: ReadonlyArray<Rec>;
  readonly merchants: ReadonlyArray<Rec>;
  readonly featured: ReadonlyArray<Rec>;
}

async function scaleRegion(
  out: string,
  region: RegionFiles,
  scale: RegionScale,
  strings: Strings,
  rng: Random,
  seed: number,
): Promise<Grown> {
  const half = scale.side / 2;
  const bounds: Bounds = { minX: -half, minY: -half, maxX: half, maxY: half };
  const ids = (list: ReadonlyArray<string>) => new Set(list);
  const take = (name: (typeof REGION_FILES)[number]) => region.files.get(name);

  // The fixture's tiles and floor pictures make way for generated ones.
  const folder = join(out, "data", "regions", region.id);
  for (const entry of existsSync(folder) ? readdirSync(folder) : []) {
    if (entry === "tiles" || entry.startsWith("floors-"))
      rmSync(join(folder, entry), { recursive: true });
  }

  const featureClones = new Map<string, Array<string>>();
  const featuresFile = rec(take("features"), "features");
  const features = field(featuresFile, "features");
  grow(features, scale.features, (base, index) => {
    const copy = rec(
      clone(base, {
        suffix: `~s${index}`,
        ids: ids(["id"]),
        strings,
        shift: scatter(base, bounds, rng),
        drop: ids(["pairedMerchants", "floorId"]),
      }),
    );
    const original = str(rec(base)["id"]);
    featureClones.set(original, [...(featureClones.get(original) ?? []), str(copy["id"])]);
    return copy;
  });

  for (const name of ["containers", "featuredContainers"] as const) {
    const file = take(name);
    if (file === undefined) continue;
    const containers = rec(file, name);
    const share = name === "containers" ? 1 : scale.featuredContainers / scale.containers;
    grow(
      field(containers, "templates"),
      Math.round(scale.containerTemplates * share),
      (base, index) => {
        const copy = rec(clone(base, { suffix: "", ids: ids([]), strings }));
        copy["path"] = str(copy["path"]).replace(/(\.\w+)?$/, `_s${index}$1`);
        return copy;
      },
    );
    grow(field(containers, "layers"), Math.round(scale.containerLayers * share), (base, index) => {
      const copy = rec(clone(base, { suffix: "", ids: ids([]), strings }));
      copy["depotPath"] = str(copy["depotPath"]).replace(/(\.\w+)?$/, `_s${index}$1`);
      copy["contentHash"] = rng.hex(16);
      return copy;
    });
    const templates = field(containers, "templates").length;
    const layers = field(containers, "layers").length;
    const target = name === "containers" ? scale.containers : scale.featuredContainers;
    grow(field(containers, "containers"), target, (base, index) => {
      const copy = rec(
        clone(base, {
          suffix: `~s${index}`,
          ids: ids(["id"]),
          strings,
          shift: scatter(base, bounds, rng),
          drop: ids(["pins", "floor"]),
        }),
      );
      copy["template"] = rng.int(templates);
      copy["source"] = { layer: rng.int(layers), chunk: rng.int(8) };
      // The fixture's containers are mostly notable ones; in the game few are.
      if (rng.next() > (name === "containers" ? 0.03 : 0.2)) {
        for (const key of ["badges", "notable", "key", "factOnOpen", "flags"]) delete copy[key];
      }
      return copy;
    });
    if ("total" in containers) containers["total"] = field(containers, "containers").length;
  }

  const floorsFile = take("containerFloors");
  if (floorsFile !== undefined) {
    grow(arr(floorsFile), scale.containerFloors, (base, index) =>
      clone(base, {
        suffix: `~s${index}`,
        ids: ids(["id"]),
        strings,
        shift: scatter(base, bounds, rng),
      }),
    );
  }

  const herbsFile = take("herbs");
  if (herbsFile !== undefined) {
    const herbs = rec(herbsFile, "herbs");
    const kinds = field(herbs, "kinds");
    grow(kinds, scale.herbKinds, (base) => clone(base, { suffix: "", ids: ids([]), strings }));
    let left = scale.herbPoints;
    kinds.forEach((kind, index) => {
      const share =
        index === kinds.length - 1
          ? left
          : Math.max(1, Math.round((scale.herbPoints / kinds.length) * (0.3 + rng.next() * 1.4)));
      const count = Math.min(left - (kinds.length - 1 - index), share);
      rec(kind)["count"] = count;
      left -= count;
    });
    const xs: Array<number> = [];
    const ys: Array<number> = [];
    const zs: Array<number> = [];
    const tags: Array<string> = [];
    // Herbs grow in patches: each kind's points gather round a few centres.
    for (const kind of kinds) {
      const count = Number(rec(kind)["count"]);
      const centres = Array.from({ length: 4 + rng.int(8) }, () =>
        scatter({ x: 0, y: 0 }, bounds, rng),
      );
      for (let index = 0; index < count; index += 1) {
        const centre = rng.pick(centres);
        xs.push(Math.round((centre.dx + (rng.next() - 0.5) * 300) * 100) / 100);
        ys.push(Math.round((centre.dy + (rng.next() - 0.5) * 300) * 100) / 100);
        zs.push(Math.round(rng.next() * 4000) / 100);
        tags.push(guid(rng, "D3"));
      }
    }
    herbs["points"] = { x: xs, y: ys, z: zs };
    if ("tags" in herbs) herbs["tags"] = tags;
  }

  const interiorsFile = take("interiors");
  if (interiorsFile !== undefined) {
    const interiors = rec(interiorsFile, "interiors");
    const list = field(interiors, "interiors");
    grow(list, scale.interiors, (base, index) => {
      const copy = rec(
        clone(base, {
          suffix: `~s${index}`,
          ids: ids(["id"]),
          strings,
          shift: scatter(base, bounds, rng),
        }),
      );
      copy["entrances"] = [];
      const interior = str(copy["id"]);
      for (const floor of field(copy, "floors")) {
        const entry = rec(floor);
        const rest = str(entry["id"]).split(".").slice(1).join(".");
        entry["id"] = rest === "" ? `${interior}.F` : `${interior}.${rest}`;
      }
      return copy;
    });
    // Every floor gets a generated picture: the second region's copies of the fixture's own name
    // pictures under the first region's folder.
    const added = list
      .flatMap((interior) => field(rec(interior), "floors"))
      .filter((floor) => isRec(rec(floor)["image"]));
    const made = await pictures(
      folder,
      `floors-${contentHash(new TextEncoder().encode(`floors ${seed}`))}`,
      "floor",
      Math.min(added.length, scale.floorPictures),
      256,
      scale.floorPictureBytes,
      seed + 50,
    );
    added.forEach((floor, index) => {
      const image = rec(rec(floor)["image"]);
      const path = made[index % Math.max(1, made.length)];
      if (path !== undefined) image["path"] = path;
      image["width"] = 256;
      image["height"] = 256;
    });
  }

  const merchantsFile = take("merchants");
  if (merchantsFile !== undefined) {
    grow(field(rec(merchantsFile), "merchants"), scale.merchants, (base, index) =>
      clone(base, {
        suffix: `~s${index}`,
        ids: ids(["id"]),
        strings,
        shift: scatter(base, bounds, rng),
      }),
    );
  }

  const monstersFile = take("monsters");
  if (monstersFile !== undefined) {
    grow(field(rec(monstersFile), "spawns"), scale.spawns, (base, index) => {
      const copy = rec(
        clone(base, {
          suffix: `~s${index}`,
          ids: ids(["id"]),
          strings,
          shift: scatter(base, bounds, rng),
        }),
      );
      for (const entry of field(copy, "entries")) {
        if (rng.next() > 0.1) delete rec(entry)["carries"];
        if (rng.next() > 0.25) delete rec(entry)["uncertainDrops"];
      }
      return copy;
    });
  }

  const questsFile = take("quests");
  const quests = questsFile === undefined ? [] : field(rec(questsFile), "quests");
  const questOriginals = quests.length;
  grow(quests, scale.quests, (base) => {
    const id = guid(rng, "A1");
    const copy = rec(
      clone(base, { suffix: "", ids: ids([]), strings, shift: scatter(base, bounds, rng) }),
    );
    const old = str(copy["id"]);
    copy["id"] = id;
    for (const objective of field(copy, "objectives")) {
      const entry = rec(objective);
      entry["id"] = str(entry["id"]).replace(old, id);
    }
    // Later quests in a chain name their predecessors; a clone starts a chain of its own. A game
    // quest has about one start, the fixture's several.
    delete copy["after"];
    copy["starts"] = field(copy, "starts").slice(0, 1);
    return copy;
  });

  region.manifest["bounds"] = bounds;
  region.manifest["layers"] = [
    await tiles(
      out,
      region.id,
      scale.side,
      "regional",
      scale.regionalTiles,
      scale.regionalTileBytes,
      seed + 100,
    ),
    await tiles(
      out,
      region.id,
      scale.side,
      "outdoor",
      scale.outdoorTiles,
      scale.outdoorTileBytes,
      seed + 200,
    ),
  ];
  return {
    featureClones,
    features: features.map((feature) => rec(feature)),
    quests: quests.slice(questOriginals).map((quest) => rec(quest)),
    merchants: listOf(take("merchants"), "merchants"),
    featured: listOf(take("featuredContainers"), "containers"),
  };
}

const statsOf = (detail: Rec): ReadonlyArray<unknown> =>
  Array.isArray(detail["stats"]) ? detail["stats"] : [];

const listOf = (file: unknown, key: string): ReadonlyArray<Rec> =>
  file === undefined ? [] : field(rec(file), key).map((entry) => rec(entry));

// --- Writing and checking ------------------------------------------------------------------

const DECODERS: ReadonlyArray<readonly [RegExp, Schema.ConstraintDecoder<unknown>]> = [
  [/\/features\.[0-9a-f]{16}\.json$/, Atlas.FeaturesFile],
  [/\/interiors\.[0-9a-f]{16}\.json$/, Atlas.InteriorIndex],
  [/\/quests\.[0-9a-f]{16}\.json$/, Atlas.QuestIndex],
  [/\/merchants\.[0-9a-f]{16}\.json$/, Atlas.MerchantsFile],
  [/\/monsters\.[0-9a-f]{16}\.json$/, Atlas.MonstersFile],
  [/\/herbs\.[0-9a-f]{16}\.json$/, Atlas.HerbsFile],
  [/\/containers(-featured)?\.[0-9a-f]{16}\.json$/, Atlas.ContainersFile],
  [/\/container-floors\.[0-9a-f]{16}\.json$/, Atlas.FloorContainers],
  [/\/manifest\.[0-9a-f]{16}\.json$/, Atlas.RegionManifest],
  [/^data\/loot\.[0-9a-f]{16}\.json$/, Atlas.LootFile],
  [/^data\/search\.[0-9a-f]{16}\.json$/, Atlas.SearchFile],
  [/^data\/bestiary\.[0-9a-f]{16}\.json$/, Atlas.BestiaryFile],
  [/^data\/gwent\.[0-9a-f]{16}\.json$/, Atlas.GwentFile],
  [/^data\/items\/catalog\.[0-9a-f]{16}\.json$/, Atlas.ItemCatalogFile],
  [/^data\/items\/details-\d+\.[0-9a-f]{16}\.json$/, Atlas.ItemDetailsFile],
  [/^data\/strings\/.*\.json$/, Atlas.StringsFile],
  [/^data\/completion\.[0-9a-f]{16}\.json$/, Atlas.CompletionFile],
  [/^data\/completion-keys\.[0-9a-f]{16}\.json$/, Atlas.CompletionKeysFile],
  [/^atlas\.json$/, Atlas.AtlasEntry],
];

// Writes `value` as `<stem>.<hash>.json` under `folder` (relative to `out`), checked against the
// app's schema for that file, and returns its path relative to `out`.
function writeJson(out: string, folder: string, stem: string, value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const path = `${folder === "" ? "" : `${folder}/`}${stem}.${contentHash(bytes)}.json`;
  check(path, value);
  writeData(out, path, bytes);
  return path;
}

function check(path: string, value: unknown): void {
  const decoder = DECODERS.find(([pattern]) => pattern.test(path))?.[1];
  if (decoder === undefined) throw new Error("missing schema for " + path);
  try {
    Schema.decodeUnknownSync(decoder)(value);
  } catch (error) {
    throw new Error(`${path} does not decode: ${String(error).slice(0, 2000)}`);
  }
}

// --- All -----------------------------------------------------------------------------------

export async function scaleFixture(
  folder: string,
  scale: Scale = REAL_SCALE,
  seed = 1,
): Promise<void> {
  const rng = random(seed);
  const out = resolve(folder);
  assertLocal(out);
  if (!Number.isSafeInteger(seed)) throw new Error("expected an integer seed");
  const before = walk(join(out, "data")).map((file) => relative(out, file).replaceAll("\\", "/"));
  assertLocal(join(out, "atlas.json"));
  const read = (path: string): unknown => JSON.parse(readFileSync(fixturePath(out, path), "utf8"));
  const atlas = rec(read("atlas.json"), "atlas.json");
  const regions = field(atlas, "regions").map((entry) => rec(entry));
  const [land] = regions;
  if (land?.["id"] !== "fixture-land" || regions.length !== 1) {
    throw new Error(
      `${out} is not a one-region fixture extraction; run pnpm run data:fixtures first`,
    );
  }
  const locales = field(atlas, "locales").map((entry) => rec(entry));
  const tables = locales.flatMap((locale) =>
    (
      [
        ["main", "strings"],
        ["items", "itemStrings"],
        ["bestiary", "bestiaryStrings"],
      ] as const
    ).flatMap(([table, key]) =>
      str(locale[key]) === ""
        ? []
        : [
            {
              locale: str(locale["tag"]),
              table,
              key,
              path: str(locale[key]),
              file: rec(read(str(locale[key]))),
            },
          ],
    ),
  );
  const strings = new Strings(
    tables,
    rng,
    {
      main: scale.stringLength,
      items: scale.itemStringLength,
      bestiary: scale.bestiaryStringLength,
    },
    {
      // Item and bestiary names are new each; the rest of the main table goes to cloned entities.
      main: scale.strings - scale.items - scale.bestiary * 2,
      items: scale.itemStrings * 0.9,
      bestiary: scale.bestiaryStrings * 0.5,
    },
  );

  // The second region is the first one under another name, before either grows.
  const landFiles = readRegion(out, land);
  const isleId = "fixture-isle";
  const renamed = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value)
        .replaceAll("fixture-land", isleId)
        .replaceAll("fixture_land", "fixture_isle"),
    );
  const isleFiles: RegionFiles = {
    id: isleId,
    manifest: rec(renamed(landFiles.manifest)),
    files: new Map([...landFiles.files].map(([name, value]) => [name, renamed(value)])),
  };
  const completionKeys = rec(read(str(atlas["completionKeys"])));
  const keyRegions = field(completionKeys, "regions");
  keyRegions.push(renamed(keyRegions[0]));

  // The second region's plan pictures are the first one's.
  cpSync(join(out, "data", "regions", landFiles.id), join(out, "data", "regions", isleId), {
    recursive: true,
    filter: (source) => !source.endsWith(".json"),
  });
  const grownLand = await scaleRegion(out, landFiles, scale.regions[0], strings, rng, seed * 1000);
  const grownIsle = await scaleRegion(
    out,
    isleFiles,
    scale.regions[1],
    strings,
    rng,
    seed * 1000 + 500,
  );

  // Completion: a clone counts where its original does.
  for (const [index, grown] of [grownLand, grownIsle].entries()) {
    const entry = rec(keyRegions[index]);
    for (const group of field(entry, "groups")) {
      const keys = field(rec(group), "keys");
      for (const key of [...keys]) {
        const feature = /^feature:(.+)$/.exec(str(key))?.[1];
        for (const copy of feature === undefined ? [] : (grown.featureClones.get(feature) ?? []))
          keys.push(`feature:${copy}`);
      }
    }
  }
  const completion = {
    regions: keyRegions.map((entry) => ({
      region: str(rec(entry)["region"]),
      groups: field(rec(entry), "groups").map((group) => ({
        group: rec(group)["group"],
        total: field(rec(group), "keys").length,
      })),
    })),
  };

  // Items: new IDs cloned from the catalogue's own, each with a name, an icon and a tooltip.
  const catalog = rec(read(str(atlas["itemCatalog"])));
  const catalogItems = field(catalog, "items");
  const loot = rec(read(str(atlas["loot"])));
  const detailPaths = field(loot, "details").map(str);
  const details = detailPaths.map((path) => field(rec(read(path)), "items"));
  const detailOf = new Map(details.flat().map((detail) => [str(rec(detail)["id"]), rec(detail)]));
  const icons = await pictures(
    out,
    "data/items",
    "generated_icon",
    scale.itemIcons,
    64,
    scale.itemIconBytes,
    seed + 7,
  );
  const newItems: Array<{
    readonly id: string;
    readonly name: string;
    readonly icon: string;
    readonly base: Rec;
  }> = [];
  grow(catalogItems, scale.items, (base, index) => {
    const copy = rec(clone(base, { suffix: "", ids: new Set(), strings }));
    const id = `${str(copy["id"])} s${index}`;
    copy["id"] = id;
    const name = strings.fresh("", 22, "main");
    copy["nameStringId"] = name;
    delete copy["kindStringId"];
    const icon = icons[index % Math.max(1, icons.length)];
    if (icon !== undefined) copy["icon"] = icon;
    newItems.push({ id, name, icon: icon ?? "", base: rec(base) });
    return copy;
  });
  const withStats = details
    .flat()
    .map((detail) => rec(detail))
    .filter((detail) => statsOf(detail).length > 0);
  for (const item of newItems) {
    const baseDetail =
      detailOf.get(str(item.base["id"])) ??
      rec(details.flat()[0] ?? { id: "", category: "misc", stats: [] });
    const detail = rec(clone(baseDetail, { suffix: "", ids: new Set(), strings }));
    detail["id"] = item.id;
    // Most game tooltips list stats, few of the fixture's do.
    const stats = withStats.length === 0 ? [] : statsOf(rng.pick(withStats));
    if (statsOf(detail).length === 0 && stats.length > 0 && rng.next() < 0.8)
      detail["stats"] = structuredClone(stats);
    details[itemShard(item.id, ITEM_DETAIL_SHARDS)]?.push(detail);
  }
  const lootItems = field(loot, "items");
  const lootOriginals = lootItems.length;
  grow(lootItems, scale.lootItems, (base, index) => {
    const item = newItems[index];
    const copy = rec(clone(base, { suffix: "", ids: new Set(), strings }));
    if (item !== undefined) {
      copy["id"] = item.id;
      copy["nameStringId"] = item.name;
      if (item.icon !== "") copy["icon"] = item.icon;
      copy["category"] = str(item.base["category"]) || str(copy["category"]);
    }
    delete copy["kindStringId"];
    delete copy["questId"];
    copy["quest"] = false;
    return copy;
  });
  const lootIds = lootItems.map((item) => str(rec(item)["id"]));
  for (const item of newItems.slice(0, lootItems.length - lootOriginals)) {
    const entry = catalogItems.find((candidate) => str(rec(candidate)["id"]) === item.id);
    if (entry !== undefined) rec(entry)["onMap"] = true;
  }
  grow(field(loot, "files"), scale.lootFiles, (base, index) => {
    const copy = rec(clone(base, { suffix: "", ids: new Set(), strings }));
    copy["depotPath"] = str(copy["depotPath"]).replace(/(\.\w+)?$/, `_s${index}$1`);
    copy["contentHash"] = rng.hex(16);
    return copy;
  });
  const lootFiles = field(loot, "files").length;
  grow(field(loot, "tables"), scale.lootTables, (base, index) => {
    const copy = rec(clone(base, { suffix: `~s${index}`, ids: new Set(["id"]), strings }));
    copy["source"] = rng.int(lootFiles);
    // A game table lists about six entries, the fixture's one or two.
    const entries = field(copy, "entries");
    const first = entries[0];
    for (let count = 2 + rng.int(9); first !== undefined && entries.length < count;)
      entries.push(structuredClone(first));
    for (const entry of entries) rec(entry)["item"] = rng.pick(lootIds);
    return copy;
  });
  const clonedQuests = [...grownLand.quests, ...grownIsle.quests];
  const questRefs = clonedQuests.map((quest) => ({
    id: str(quest["id"]),
    titleStringId: str(quest["titleStringId"]),
  }));
  const extendQuests = (list: Array<unknown>, target: number) => {
    for (const quest of questRefs) {
      if (list.length >= target) break;
      list.push(quest);
    }
  };
  if (Array.isArray(loot["quests"])) extendQuests(field(loot, "quests"), scale.lootQuests);
  extendQuests(field(catalog, "quests"), scale.catalogQuests);

  // Bestiary entries, with long descriptions and their own pictures.
  const bestiary = rec(read(str(atlas["bestiary"])));
  const entries = field(bestiary, "entries");
  const bestiaryArt = await pictures(
    out,
    "data/bestiary",
    "generated_monster",
    scale.bestiaryPictures,
    256,
    scale.bestiaryPictureBytes,
    seed + 11,
  );
  const newMonsters: Array<Rec> = [];
  grow(entries, scale.bestiary, (base, index) => {
    const copy = rec(clone(base, { suffix: `S${index}`, ids: new Set(["tag"]), strings }));
    copy["id"] = guid(rng, "BE5");
    copy["nameStringId"] = strings.fresh("", 18, "main");
    for (const description of field(copy, "descriptions")) {
      const entry = rec(description);
      entry["guid"] = guid(rng, "BE5");
      entry["stringId"] = strings.fresh("", undefined, "bestiary");
    }
    const icon = bestiaryArt[(index * 2) % Math.max(1, bestiaryArt.length)];
    const picture = bestiaryArt[(index * 2 + 1) % Math.max(1, bestiaryArt.length)];
    if (icon !== undefined) copy["icon"] = icon;
    if (picture !== undefined && "picture" in copy) copy["picture"] = picture;
    newMonsters.push(copy);
    return copy;
  });

  // Gwent cards, players and decks.
  const gwent = rec(read(str(atlas["gwent"])));
  const cards = field(gwent, "cards");
  const gwentArt = await pictures(
    out,
    "data/gwent",
    "generated_card",
    scale.gwentPictures,
    160,
    scale.gwentPictureBytes,
    seed + 13,
  );
  let cardIndex = Math.max(...cards.map((card) => Number(rec(card)["index"]) || 0)) + 1;
  const newCards: Array<Rec> = [];
  grow(cards, scale.gwentCards, (base, index) => {
    const copy = rec(clone(base, { suffix: `_s${index}`, ids: new Set(["id"]), strings }));
    copy["index"] = cardIndex++;
    const small = gwentArt[(index * 2) % Math.max(1, gwentArt.length)];
    const large = gwentArt[(index * 2 + 1) % Math.max(1, gwentArt.length)];
    if (small !== undefined && large !== undefined) copy["picture"] = { small, large };
    newCards.push(copy);
    return copy;
  });
  grow(field(gwent, "decks"), scale.gwentDecks, (base, index) =>
    clone(base, { suffix: `_s${index}`, ids: new Set(["id"]), strings }),
  );
  grow(field(gwent, "players"), scale.gwentPlayers, (base, index) => {
    const copy = rec(clone(base, { suffix: `_s${index}`, ids: new Set(["id"]), strings }));
    copy["features"] = [];
    copy["merchants"] = [];
    return copy;
  });

  // Search: the new pins, quests, items, monsters and cards, appended so existing indexes hold.
  const search = rec(read(str(atlas["search"])));
  field(search, "regions").push(isleId);
  const spots = field(search, "spots");
  const firstNew = spots.length;
  for (const [region, grown] of [grownLand, grownIsle].entries()) {
    const at = (entity: Rec) => {
      const position = firstPoint(entity);
      return {
        sel: entity["id"],
        ...(position === undefined ? {} : { x: position.x, y: position.y }),
        region,
      };
    };
    for (const feature of grown.features)
      spots.push({ _tag: "Pin", ...at(feature), pinType: feature["pinType"] });
    for (const merchant of grown.merchants) {
      spots.push({
        _tag: "Merchant",
        ...at(merchant),
        pinType: merchant["pinType"],
        kinds: merchant["pinTypes"],
      });
    }
    for (const container of grown.featured)
      spots.push({ _tag: "Container", ...at(container), kind: container["kind"] });
  }
  const spotsOf = (tags: ReadonlyArray<string>) =>
    spots.flatMap((spot, index) =>
      index >= firstNew && tags.includes(str(rec(spot)["_tag"])) ? [index] : [],
    );
  const sellers = spotsOf(["Merchant"]);
  const holders = spotsOf(["Container", "Pin"]);
  // The game's items are sold by about 9 merchants and may lie in about 28 containers each.
  const some = (from: ReadonlyArray<number>, mean: number) =>
    rng.next() < 0.5
      ? []
      : [...new Set(Array.from({ length: rng.int(mean * 4) }, () => rng.pick(from)))];
  const searchQuests = field(search, "quests");
  for (const [region, grown] of [grownLand, grownIsle].entries()) {
    for (const quest of grown.quests) {
      if (searchQuests.length >= scale.searchQuests) break;
      searchQuests.push({
        region,
        id: quest["id"],
        titleStringId: quest["titleStringId"],
        type: quest["type"],
        expansion: quest["expansion"],
      });
    }
  }
  const searchItems = field(search, "items");
  const itemOriginals = searchItems.length;
  grow(searchItems, scale.searchItems, (base, index) => {
    const item = newItems[index];
    const copy = rec(clone(base, { suffix: "", ids: new Set(), strings }));
    if (item !== undefined) {
      copy["nameStringId"] = item.name;
      if (item.icon !== "") copy["icon"] = item.icon;
    }
    delete copy["ngPlusOf"];
    return copy;
  });
  for (const item of searchItems.slice(itemOriginals)) {
    const entry = rec(item);
    entry["sold"] = [...new Set([...field(entry, "sold").map(Number), ...some(sellers, 9)])];
    const mayHold = some(holders, 28);
    if (mayHold.length > 0) entry["mayHold"] = mayHold;
  }
  const searchMonsters = Array.isArray(search["monsters"]) ? field(search, "monsters") : [];
  for (const monster of newMonsters) {
    searchMonsters.push({
      entry: monster["id"],
      nameStringId: monster["nameStringId"],
      ...(typeof monster["icon"] === "string" ? { icon: monster["icon"] } : {}),
      spawns: [],
    });
  }
  const searchCards = field(search, "cards");
  for (const card of newCards) {
    const base = rec(searchCards[0] ?? {});
    searchCards.push({
      ...base,
      nameStringId: card["nameStringId"],
      ...(isRec(card["picture"]) ? { picture: card["picture"]["small"] } : {}),
    });
  }

  // Filler strings, so each table holds as many texts as the real one.
  for (const [table, target] of [
    ["main", scale.strings],
    ["items", scale.itemStrings],
    ["bestiary", scale.bestiaryStrings],
  ] as const) {
    while (strings.count(table) < target) strings.fresh("", undefined, table);
  }

  // Write: new files first, then the old ones of the fixture go.
  const written = new Set<string>();
  const keep = (path: string) => {
    written.add(path);
    return path;
  };
  const regionEntry = (region: RegionFiles, entry: Rec) => {
    const folder = `data/regions/${region.id}`;
    const listed = rec(region.manifest["files"]);
    for (const [name, value] of region.files) {
      const stem = str(listed[name]).replace(/\.[0-9a-f]{16}\.json$/, "");
      listed[name] = keep(writeJson(out, folder, stem, value)).slice(folder.length + 1);
    }
    region.manifest["id"] = region.id;
    const manifest = keep(writeJson(out, folder, "manifest", region.manifest));
    return { ...entry, id: region.id, manifest };
  };
  atlas["regions"] = [regionEntry(landFiles, land), regionEntry(isleFiles, rec(renamed(land)))];
  for (const [index, items] of details.entries()) {
    detailPaths[index] = keep(writeJson(out, "data/items", `details-${index}`, { items }));
  }
  loot["details"] = detailPaths;
  atlas["loot"] = keep(writeJson(out, "data", "loot", loot));
  atlas["itemCatalog"] = keep(writeJson(out, "data/items", "catalog", catalog));
  atlas["bestiary"] = keep(writeJson(out, "data", "bestiary", bestiary));
  atlas["gwent"] = keep(writeJson(out, "data", "gwent", gwent));
  atlas["search"] = keep(writeJson(out, "data", "search", search));
  atlas["completion"] = keep(writeJson(out, "data", "completion", completion));
  atlas["completionKeys"] = keep(writeJson(out, "data", "completion-keys", completionKeys));
  for (const table of tables) {
    const locale = locales.find((entry) => str(entry["tag"]) === table.locale);
    if (locale === undefined) continue;
    const stem = table.path.replace(/^data\/strings\//, "").replace(/\.[0-9a-f]{16}\.json$/, "");
    locale[table.key] = keep(writeJson(out, "data/strings", stem, table.file));
  }
  check("atlas.json", atlas);
  writeFileSync(join(out, "atlas.json"), JSON.stringify(atlas));
  for (const file of before) {
    if (
      file.endsWith(".json") &&
      !written.has(file) &&
      /\.[0-9a-f]{16}\.json$/.test(file) &&
      !/^data\/(coverage|legend|pin-symbols|ui-elements|world-view)\./.test(file)
    ) {
      rmSync(join(out, file));
    }
  }
}

// A linked subtree or a linked file could redirect the in-place rewrite outside the fixture.
function assertLocal(path: string): void {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1))
    throw new Error("linked fixture path: " + path);
}

function walk(dir: string): ReadonlyArray<string> {
  assertLocal(dir);
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    assertLocal(path);
    return [path];
  });
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      data: { type: "string", default: "public" },
      scale: { type: "string", default: "real" },
      seed: { type: "string", default: "1" },
    },
  });
  if (values.scale !== "real") {
    console.error("usage: node tools/fixtures/scale.ts --scale real [--data public] [--seed 1]");
    process.exitCode = 1;
  } else {
    await scaleFixture(values.data, REAL_SCALE, Number(values.seed));
    console.log(`scaled the fixture in ${values.data} to real-data magnitudes`);
  }
}
