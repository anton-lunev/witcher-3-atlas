import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// A single splat spans folders, while a named placeholder matches one path segment.
export function readHeaders(
  dist: string,
): (path: string) => ReadonlyArray<readonly [string, string]> {
  const file = join(dist, "_headers");
  if (!existsSync(file)) return () => [];
  const rules: Array<{ pattern: RegExp; headers: Array<readonly [string, string]> }> = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if (/^\s/.test(line)) {
      const [name, ...value] = line.trim().split(":");
      if (name !== undefined) rules.at(-1)?.headers.push([name.trim(), value.join(":").trim()]);
    } else {
      const source = line
        .trim()
        .replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replaceAll("*", ".*")
        .replaceAll(/:[a-zA-Z]\w*/gu, "[^/]+");
      rules.push({ pattern: new RegExp(`^${source}$`), headers: [] });
    }
  }
  return (path) => rules.flatMap(({ pattern, headers }) => (pattern.test(path) ? headers : []));
}
