import { cpus } from "node:os";
import { round } from "./stats.ts";

// Above this share of the whole machine busy, other work competes with the measured page.
export const CONTENDED_PCT = 40;

function snapshot() {
  let busy = 0;
  let total = 0;
  for (const { times } of cpus()) {
    busy += times.user + times.nice + times.sys + times.irq;
    total += times.user + times.nice + times.sys + times.irq + times.idle;
  }
  return { busy, total };
}

// Starts measuring how busy the whole machine is; the returned function gives the percentage since.
export function machineLoad(): () => number {
  const start = snapshot();
  return () => {
    const end = snapshot();
    const total = end.total - start.total;
    return total <= 0 ? Number.NaN : round((100 * (end.busy - start.busy)) / total);
  };
}
