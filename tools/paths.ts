// Path containment for the tools that write or empty a folder: the extractor and the fidelity check.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

/** True when `path` is `parent` or inside it; a path on another drive is not. */
export function within(parent: string, path: string): boolean {
  const rest = relative(parent, path);
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
}

/**
 * The absolute `path` with links and junctions resolved: the real path of its
 * nearest existing ancestor, then the segments below that ancestor.
 */
export function realPath(path: string): string {
  const below: Array<string> = [];
  let existing = path;
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) {
      return path;
    }
    below.unshift(basename(existing));
    existing = parent;
  }
  return join(realpathSync.native(existing), ...below);
}

/**
 * True when writing to `written` could touch `kept`: `written` is `kept` or inside it, or `kept`
 * is inside `replaced`, the folder under `written` that is emptied (`written` itself by default);
 * as written or where links and junctions lead. All three are absolute.
 */
export function overlaps(kept: string, written: string, replaced: string = written): boolean {
  const unsafe = (k: string, w: string, r: string): boolean => within(k, w) || within(r, k);
  return (
    unsafe(kept, written, replaced) || unsafe(realPath(kept), realPath(written), realPath(replaced))
  );
}
