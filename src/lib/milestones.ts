// The marks the performance harness reads (docs/performance.md, Milestones). Each is set again on
// every region load; the harness takes the first one after the moment it measures from.
export type Milestone =
  | "atlas:first-tile"
  | "atlas:map-complete"
  | "atlas:pins-drawn"
  | "atlas:panel-interactive";

export function markMilestone(name: Milestone): void {
  performance.mark(name);
}
