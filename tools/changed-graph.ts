import { globSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

// Files a test reads with `fs` instead of importing them.
const READS: Readonly<Record<string, string>> = {
  "tests/style/simple-values.test.ts": "src/**/*.{css,ts,tsx}",
  "tests/tools/test-shards.test.ts": "tests/shard-durations.json",
};
const WORKER = /new Worker\(\s*new URL\(\s*("[^"]+")\s*,\s*import\.meta\.url\s*\)/g;

// `--changed` walks imports in the ssr environment only, browser projects too (docs/performance.md,
// Changed tests); a worker entry is added as a dynamic import that never runs, so its imports count.
export const changedGraph = (root: string): Plugin => {
  const readsOf = (id: string) => READS[path.relative(root, id).replaceAll("\\", "/")];
  return {
    name: "atlas:changed-graph",
    enforce: "pre",
    // A cached transform would keep the file list it globbed first, missing files added since.
    configureVitest({ defineCacheKeyGenerator }) {
      defineCacheKeyGenerator(({ id }) => (readsOf(id) ? false : undefined));
    },
    transform(code, id) {
      if (this.environment.name !== "ssr") return;
      const reads = readsOf(id);
      const files = reads ? globSync(reads, { cwd: root }) : [];
      for (const file of files) this.addWatchFile(path.resolve(root, file));
      const workers = Array.from(code.matchAll(WORKER), (match) => `import(${match[1]})`);
      if (workers.length === 0) return;
      // Appended after the last line, so the source map stays valid.
      return { code: `${code}\nvoid (() => [${workers.join(", ")}]);\n`, map: null };
    },
  };
};
