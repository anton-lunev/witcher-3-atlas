import path from "node:path";
import type { Plugin } from "vite";
import { GitVCSProvider, type VCSProvider } from "vitest/node";
import { DURATIONS_FILE } from "./test-shards.ts";

// Vitest drops missing files from the graph, so watched files miss deletions.
export const changedFiles: VCSProvider = {
  async findChangedFiles(options) {
    const files = await new GitVCSProvider().findChangedFiles(options);
    const changed = files.map((file) => path.relative(options.root, file).replaceAll("\\", "/"));
    if (changed.some((file) => path.matchesGlob(file, "src/**/*.{css,ts,tsx}"))) {
      files.push(path.resolve(options.root, "tests/style/simple-values.test.ts"));
    }
    if (changed.includes(DURATIONS_FILE)) {
      files.push(path.resolve(options.root, "tests/tools/test-shards.test.ts"));
    }
    return files;
  },
};

const WORKER =
  /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*(["'`])([^"'`]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g;

// Vitest walks browser imports in SSR. Only the client version executes in Chromium.
export const workerGraph = (): Plugin => ({
  name: "atlas:worker-graph",
  enforce: "pre",
  transform(code) {
    if (this.environment.name !== "ssr") return;
    const workers = Array.from(
      code.matchAll(WORKER),
      (match) => `import(${JSON.stringify(match[2])})`,
    );
    if (workers.length === 0) return;
    return { code: `${code}\nvoid (() => [${workers.join(", ")}]);\n`, map: null };
  },
});
