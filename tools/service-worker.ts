import { readFileSync } from "node:fs";

export function serviceWorker(build: string, files: readonly string[]) {
  return `const build = ${JSON.stringify(build)};
const precache = ${JSON.stringify(files)};
${readFileSync(new URL("./sw.js", import.meta.url), "utf8")}`;
}
