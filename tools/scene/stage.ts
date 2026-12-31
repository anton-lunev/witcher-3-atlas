import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { contentHash, hashedName } from "../hash.ts";
import { readJson } from "../read-json.ts";

const MARKER = ".staged-scenes";

// Older local outputs link straight into the game extract. Only replace the link itself.
export function stageScenes(source: string, out: string): void {
  const dest = join(out, "scenes");
  const known = lstatSync(dest, { throwIfNoEntry: false });
  if (known && !known.isSymbolicLink()) {
    const path = relative(realpathSync(dest), realpathSync(source));
    const outside = isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`);
    if (!outside || !lstatSync(join(dest, MARKER), { throwIfNoEntry: false })?.isFile())
      throw new Error(`Refusing to replace ${dest}. Choose another --out directory.`);
  }
  const temp = mkdtempSync(join(out, ".stage-"));
  try {
    cpSync(source, temp, { recursive: true, dereference: true });
    writeFileSync(join(temp, MARKER), "");
    if (known?.isSymbolicLink()) unlinkSync(dest);
    else if (known) rmSync(dest, { recursive: true });
    renameSync(temp, dest);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function checkUnlinked(path: string): void {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error(`Cannot optimize linked scene files in ${path}`);
}

function writeOnce(path: string, bytes: Buffer): void {
  checkUnlinked(path);
  if (!existsSync(path)) writeFileSync(path, bytes, { flag: "wx" });
  else if (!bytes.equals(readFileSync(path))) throw new Error(`Conflicting pack ${path}`);
}

// Coalesce texture sheets and tree packs in a staged copy. Their hashes also allow cache reuse
// when a second region is added later, even if the first region was originally served alone.
export function shareSceneFiles(out: string): void {
  const root = join(out, "scenes");
  if (!existsSync(root)) return;
  const atlas = join(out, "atlas.json");
  const shared = join(root, "shared");
  const removed = new Set<string>();
  checkUnlinked(root);
  checkUnlinked(shared);
  checkUnlinked(atlas);
  const entry = JSON.stringify(readJson(atlas), (key, path: unknown) => {
    if (key !== "scene" || typeof path !== "string") return path;
    const match = /^scenes\/([-a-z0-9]+)\/scene\.[\da-f]{16}\.json$/u.exec(path);
    if (!match) return path;
    const dir = join(root, match[1]!);
    checkUnlinked(dir);
    const manifest = join(out, path);
    let changed = false;
    const updated = JSON.stringify(readJson(manifest), (_, name: unknown) => {
      if (typeof name !== "string") return name;
      const file = /^(?:surfaces|trees|roof|facade|prop)\.([\da-f]{16})\.(?:webp|bin)$/u.exec(name);
      if (!file) return name;
      const local = join(dir, name);
      const bytes = readFileSync(local);
      if (contentHash(bytes) !== file[1]) throw new Error(`Invalid content hash for ${local}`);
      mkdirSync(shared, { recursive: true });
      writeOnce(join(shared, name), bytes);
      removed.add(local);
      changed = true;
      return `../shared/${name}`;
    });
    if (!changed) return path;
    removed.add(manifest);
    const bytes = Buffer.from(updated);
    const name = hashedName("scene", "json", bytes);
    writeOnce(join(dir, name), bytes);
    return `scenes/${match[1]}/${name}`;
  });
  if (!removed.size) return;
  writeFileSync(atlas, entry);
  for (const file of removed) unlinkSync(file);
}
