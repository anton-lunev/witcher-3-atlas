import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Order } from "effect";

/** By `path`, in code-unit order, so the result is the same in every locale. */
export const byPath = Order.mapInput(
  Order.String,
  (member: { readonly path: string }) => member.path,
);

/** The first 16 hex digits of the SHA-256 of `bytes`. */
export function contentHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

/**
 * The `contentHash` of one `<path>\t<hash>\n` line per member, sorted by path,
 * so the result does not depend on the order of `members`.
 */
export function directoryHash(
  members: ReadonlyArray<{ readonly path: string; readonly hash: string }>,
): string {
  const lines = members
    .toSorted(byPath)
    .map((member) => `${member.path}\t${member.hash}\n`)
    .join("");
  return contentHash(new TextEncoder().encode(lines));
}

/**
 * Renames the folder `temporary` to `<parent>/<prefix>-<hash>`, `<hash>` being
 * the `directoryHash` of `members`, and returns the new folder's name. A folder
 * of that name is replaced: it holds the same files, from an earlier run.
 */
export function publishHashedDir(
  temporary: string,
  parent: string,
  prefix: string,
  members: ReadonlyArray<{ readonly path: string; readonly hash: string }>,
): string {
  const name = `${prefix}-${directoryHash(members)}`;
  const target = join(parent, name);
  rmSync(target, { recursive: true, force: true });
  renameSync(temporary, target);
  return name;
}

/** The file name `<name>.<hash>.<extension>` of `bytes`, with their `contentHash`. */
export const hashedName = (name: string, extension: string, bytes: Uint8Array): string =>
  `${name}.${contentHash(bytes)}.${extension}`;

/**
 * Writes `bytes` to `dir` under their `hashedName`, creating `dir`, and
 * returns the file name without the directory.
 */
export function writeHashed(
  dir: string,
  name: string,
  extension: string,
  bytes: Uint8Array,
): string {
  const fileName = hashedName(name, extension, bytes);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fileName), bytes);
  return fileName;
}
