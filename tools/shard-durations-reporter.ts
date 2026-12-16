import { writeFileSync } from "node:fs";
import type { Reporter, TestModule, Vitest } from "vitest/node";
import { shardKey } from "./test-shards.ts";

// Records each file's time from environment setup to its last hook, under the run's real load,
// for `tools/test-shards.ts` to merge (docs/performance.md, Test speed).
export default class ShardDurationsReporter implements Reporter {
  private root = "";
  private readonly seconds = new Map<string, number>();

  onInit(vitest: Vitest): void {
    this.root = vitest.config.root;
  }

  onTestModuleEnd(module: TestModule): void {
    const d = module.diagnostic();
    const total =
      d.environmentSetupDuration +
      d.prepareDuration +
      d.collectDuration +
      d.setupDuration +
      d.duration;
    this.seconds.set(
      shardKey(module.project.name, this.root, module.moduleId),
      Math.round(total / 100) / 10,
    );
  }

  onTestRunEnd(): void {
    const out = process.env["SHARD_DURATIONS_OUT"];
    if (!out) return;
    try {
      writeFileSync(out, `${JSON.stringify(Object.fromEntries(this.seconds), null, 2)}\n`);
    } catch (error) {
      console.warn("Could not write shard durations", error);
    }
  }
}
